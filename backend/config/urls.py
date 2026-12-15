from django.urls import path
from tramites import account_management, form_suggestions, self_service, statistics, template_management, views

urlpatterns = [
    path("api/health/", views.health),
    path("api/session/", views.session),
    path("api/login/", views.sign_in),
    path("api/logout/", views.sign_out),
    path("api/account/password/", account_management.change_password),
    path("api/account/profile/", self_service.own_profile),
    path("api/account/photo/", self_service.own_photo),
    path("api/account/recovery/", self_service.request_recovery),
    path("api/account/recovery/check/", self_service.check_recovery),
    path("api/account/recovery/confirm/", self_service.confirm_recovery),
    path("api/manage/accounts/", account_management.accounts),
    path("api/manage/statistics/", statistics.dashboard),
    path("api/manage/accounts/<int:pk>/", account_management.edit_account),
    path("api/cases/", views.cases),
    path("api/form-suggestions/", form_suggestions.suggestions),
    path("api/templates/", template_management.templates),
    path("api/templates/<int:pk>/", template_management.template_detail),
    path("api/cases/<int:pk>/", views.detail),
    path("api/cases/<int:pk>/correct/", views.correct),
    path("api/cases/<int:pk>/action/", views.action),
    path("api/cases/<int:pk>/elaboration/", views.elaborate),
    path("api/cases/<int:pk>/documents/", views.upload),
    path("api/cases/<int:pk>/bundle/", views.bundle),
    path("api/documents/<int:pk>/", views.download),
]
