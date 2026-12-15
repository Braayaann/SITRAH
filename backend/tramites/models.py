import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone

from .flow import USER_MANAGER_ROLE

class Unit(models.Model):
    name = models.CharField(max_length=160, unique=True)
    active = models.BooleanField(default=True)

class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    role = models.CharField(max_length=30)
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, null=True, blank=True)

    can_manage_users = models.BooleanField(default=False)
    must_change_password = models.BooleanField(default=False)

    @property
    def manages_users(self):
        return self.role == USER_MANAGER_ROLE and self.can_manage_users

    @property
    def photo_url(self):
        version = ProfilePhoto.objects.filter(profile=self).values_list("version", flat=True).first()
        return f"/api/account/photo/?v={version}" if version else None


class ProfilePhoto(models.Model):
    profile = models.OneToOneField(Profile, on_delete=models.CASCADE)
    image = models.BinaryField(editable=False)
    version = models.UUIDField(default=uuid.uuid4, editable=False)


class Template(models.Model):
    title = models.CharField(max_length=160)
    filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=110)
    content = models.BinaryField(editable=False)
    version = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)
    removed_at = models.DateTimeField(null=True, blank=True)


class AccountEvent(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    account = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    action = models.CharField(max_length=80)
    changes = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class RecoveryThrottle(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    started_at = models.DateTimeField(default=timezone.now)
    attempts = models.PositiveIntegerField(default=0)


class AnnualSequence(models.Model):
    year = models.PositiveIntegerField(primary_key=True)
    last = models.PositiveIntegerField(default=0)

class Case(models.Model):
    folio = models.CharField(max_length=40, null=True, unique=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    approval_route = models.CharField(max_length=20, blank=True)
    exceeds_20_utm = models.BooleanField(null=True, blank=True)
    approval_observed = models.BooleanField(default=False)
    approved_at = models.DateTimeField(null=True, blank=True)
    legacy_payment = models.BooleanField(default=False)
    documents_valid_since = models.DateTimeField(null=True, blank=True)
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    payload = models.JSONField(default=dict)
    stage = models.CharField(max_length=30, default="documental")
    returned_from = models.CharField(max_length=30, blank=True)
    review_queue = models.JSONField(default=list, blank=True)
    # Solo para conservar registros históricos. Los trámites actuales usan el PDF firmado.
    bank = models.JSONField(default=dict, blank=True)
    analyst = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="assigned_cases")
    version = models.PositiveIntegerField(default=1)
    stage_since = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    agreement = models.CharField(max_length=80, null=True, blank=True, unique=True)
    decree = models.CharField(max_length=80, null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    @property
    def status(self):
        if self.cancelled_at:
            return "cancelled"
        if self.closed_at:
            return "closed"
        if self.returned_from:
            return "returned"
        return "active"

    @property
    def number(self):
        return self.folio or f"SIT-{timezone.localtime(self.created_at).year}-{self.pk:05d}"

class Event(models.Model):
    case = models.ForeignKey(Case, on_delete=models.CASCADE, related_name="events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    actor_name = models.CharField(max_length=301, blank=True)
    action = models.CharField(max_length=80)
    origin = models.CharField(max_length=30)
    destination = models.CharField(max_length=30)
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

class Consultation(models.Model):
    case = models.ForeignKey(Case, on_delete=models.CASCADE, related_name="consultations")
    specialty = models.CharField(max_length=30)
    question = models.TextField()
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    decision = models.CharField(max_length=20, default="pending")
    answer = models.TextField(blank=True)
    answered_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["case", "specialty"], condition=models.Q(decision="pending"), name="unique_pending_consultation")]

class Installment(models.Model):
    case = models.ForeignKey(Case, on_delete=models.CASCADE, related_name="installments")
    month = models.CharField(max_length=7)
    amount = models.PositiveBigIntegerField()
    paid_on = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["case", "month"], name="unique_installment_month")]

def document_path(instance, filename):
    return f"cases/{instance.case_id}/{uuid.uuid4().hex}.pdf"

class Document(models.Model):
    case = models.ForeignKey(Case, on_delete=models.CASCADE, related_name="documents")
    installment = models.ForeignKey(Installment, on_delete=models.PROTECT, null=True, blank=True)
    kind = models.CharField(max_length=30)
    name = models.CharField(max_length=255)
    file = models.FileField(upload_to=document_path)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
