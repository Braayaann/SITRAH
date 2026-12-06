from collections import Counter, defaultdict
from datetime import datetime, time, timedelta
from itertools import groupby
from math import ceil
from statistics import median

from django.db.models import Count, F, Min
from django.http import JsonResponse
from django.utils import timezone

from .flow import STAGES
from .models import Case, Event
from .validation import Invalid
from .views import APPROVAL_LABELS, api, profile


PERIODS = {"30":30, "90":90, "365":365}
RETURN_ACTIONS = ("Solicitud devuelta a la unidad", "Respaldos devueltos a la unidad")
APPROVAL_EVENTS = {
    "Convenio aprobado · "+label: route for route,label in APPROVAL_LABELS.items()
}


def days_between(start, end):
    return (end-start).total_seconds()/86400


def distribution(values):
    if not values:
        return {"count":0,"median_days":None,"p90_days":None}
    ordered = sorted(values)
    return {
        "count":len(ordered),
        "median_days":round(median(ordered),2),
        "p90_days":round(ordered[ceil(len(ordered)*0.9)-1],2),
    }


def backlog(now):
    active = Case.objects.filter(cancelled_at__isnull=True,closed_at__isnull=True)
    counts = active.values("stage").annotate(count=Count("id"),oldest=Min("stage_since"))
    by_stage = {row["stage"]:row for row in counts}
    return [{
        "stage":key,
        "count":by_stage[key]["count"] if key in by_stage else 0,
        "oldest_since":by_stage[key]["oldest"] if key in by_stage else None,
        "oldest_days":round(days_between(by_stage[key]["oldest"],now),2) if key in by_stage else None,
    } for key,_,_ in STAGES]


def stage_durations(start, now):
    transitions = Event.objects.exclude(origin=F("destination")).filter(created_at__lte=now)
    recent_cases = transitions.filter(created_at__gte=start).values("case_id")
    history = transitions.filter(case_id__in=recent_cases).order_by("case_id","created_at","pk").values_list(
        "case_id","origin","destination","action","created_at","case__created_at",
    )
    durations = defaultdict(list)
    approvals = defaultdict(list)
    for _,visits in groupby(history.iterator(chunk_size=2000),key=lambda visit:visit[0]):
        entered_at = None
        entered_stage = None
        for _,origin,destination,action,when,created in visits:
            if origin == "intake" and action == "Solicitud ingresada":
                entered_stage,entered_at = origin,created
            if when >= start and entered_at is not None and origin == entered_stage and when >= entered_at:
                elapsed = days_between(entered_at,when)
                durations[origin].append(elapsed)
                if origin == "contraloria" and destination == "boletas":
                    approvals[APPROVAL_EVENTS.get(action,"legacy")].append(elapsed)
            entered_stage,entered_at = destination,when
    return durations,approvals


def closed_times(start, now):
    closed = Case.objects.filter(closed_at__range=(start,now),closed_at__gte=F("created_at"),
                                  cancelled_at__isnull=True).values_list("created_at","closed_at","approval_route")
    all_values = []
    by_route = defaultdict(list)
    for created,closed_at,route in closed.iterator(chunk_size=2000):
        elapsed = days_between(created,closed_at)
        all_values.append(elapsed)
        by_route[route if route in APPROVAL_LABELS else "legacy"].append(elapsed)
    return distribution(all_values),by_route


def returns_by_reason(start, now):
    returned = Event.objects.filter(action__in=RETURN_ACTIONS,created_at__range=(start,now)).order_by(
        "-created_at","-pk",
    ).values_list("origin","note","case_id")
    stage_counts = Counter()
    reason_counts = Counter()
    labels = {}
    cases = set()
    for stage,note,case_id in returned.iterator(chunk_size=2000):
        reason = " ".join(note.split()) or "Sin motivo registrado"
        key = (stage,reason.casefold())
        labels.setdefault(key,reason)
        stage_counts[stage] += 1
        reason_counts[key] += 1
        cases.add(case_id)
    return {
        "count":sum(stage_counts.values()),
        "cases":len(cases),
        "stages":[{"stage":key,"count":stage_counts[key]} for key,_,_ in STAGES if stage_counts[key]],
        "reason_groups":len(reason_counts),
        "reasons":[{"stage":key[0],"reason":labels[key],"count":count} for key,count in
                   sorted(reason_counts.items(),key=lambda item:(-item[1],item[0]))[:20]],
    }


@api("GET")
def dashboard(request):
    if not profile(request).manages_users:
        raise Invalid("Tu cuenta no tiene acceso a las estadísticas de administración.",403)
    period = request.GET.get("days","30")
    if period not in PERIODS:
        raise Invalid("Selecciona un período de 30, 90 o 365 días.")

    now = timezone.now()
    first_day = timezone.localdate(now)-timedelta(days=PERIODS[period]-1)
    start = datetime.combine(first_day,time.min,tzinfo=timezone.get_current_timezone())
    stages,approvals = stage_durations(start,now)
    closed,closed_routes = closed_times(start,now)
    return JsonResponse({
        "as_of":now,
        "from_date":first_day,
        "to_date":timezone.localdate(now),
        "backlog":backlog(now),
        "durations":{
            "stages":[{"stage":key,**distribution(stages[key])} for key,_,_ in STAGES],
            "closed":closed,
            "routes":[{"route":route,"approval":distribution(approvals[route]),
                       "closed":distribution(closed_routes[route])}
                      for route in (*APPROVAL_LABELS,"legacy")],
        },
        "returns":returns_by_reason(start,now),
    })
