from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.db import transaction
from django.utils import timezone
from django.db.models import Count, Q
from .models import Laptop, Assignment, User
import json
from datetime import date, datetime, time


def ranges_overlap(sd_a, st_a, ed_a, et_a, sd_b, st_b, ed_b, et_b):
    def to_dt(d_str, t_str):
        t_str = str(t_str)[:5]
        return datetime.strptime(f"{d_str} {t_str}", "%Y-%m-%d %H:%M")
    a_start = to_dt(sd_a, st_a)
    a_end   = to_dt(ed_a, et_a)
    b_start = to_dt(sd_b, st_b)
    b_end   = to_dt(ed_b, et_b)
    return a_start < b_end and a_end > b_start


# ─────────────────────────────────────────────────────────────
# DASHBOARD
# ─────────────────────────────────────────────────────────────
def dashboard(request):
    total       = Laptop.objects.count()
    available   = Laptop.objects.filter(status='available').count()
    in_use      = Laptop.objects.filter(status='in_use').count()
    maintenance = Laptop.objects.filter(status='maintenance').count()
    with_us     = Laptop.objects.filter(status='with_us').count()
    return JsonResponse({
        "total": total, "available": available,
        "in_use": in_use, "maintenance": maintenance, "with_us": with_us,
    })


# ─────────────────────────────────────────────────────────────
# AVAILABILITY — just counts + names, no assign
# GET /api/availability/
# ─────────────────────────────────────────────────────────────
def availability(request):
    available_laptops = Laptop.objects.filter(status='available').order_by('name')
    in_use_laptops    = Laptop.objects.filter(status='in_use').order_by('name')
    maintenance_laptops = Laptop.objects.filter(status='maintenance').order_by('name')
    with_us_laptops   = Laptop.objects.filter(status='with_us').order_by('name')

    def laptop_data(l):
        active = Assignment.objects.filter(laptop=l, status='active').select_related('user').first()
        return {
            "id":          l.id,
            "name":        l.name,
            "model":       l.model,
            "ram_gb":      l.ram_gb,
            "serial":      l.serial_number or "—",
            "location":    l.location or "—",
            "status":      l.status,
            "assigned_to": active.user.name if active and active.user else None,
            "due_back":    str(active.end_date) + " " + str(active.end_time)[:5] if active else None,
        }

    return JsonResponse({
        "available":   [laptop_data(l) for l in available_laptops],
        "in_use":      [laptop_data(l) for l in in_use_laptops],
        "maintenance": [laptop_data(l) for l in maintenance_laptops],
        "with_us":     [laptop_data(l) for l in with_us_laptops],
        "counts": {
            "available":   available_laptops.count(),
            "in_use":      in_use_laptops.count(),
            "maintenance": maintenance_laptops.count(),
            "with_us":     with_us_laptops.count(),
            "total":       Laptop.objects.count(),
        }
    })


# ─────────────────────────────────────────────────────────────
# LAPTOPS BY TIME RANGE (kept for internal use)
# ─────────────────────────────────────────────────────────────
def laptops_by_time(request):
    start_date = request.GET.get('start_date', str(date.today()))
    start_time = request.GET.get('start_time', '00:00')
    end_date   = request.GET.get('end_date',   str(date.today()))
    end_time   = request.GET.get('end_time',   '23:59')

    active_assignments = Assignment.objects.filter(status='active').select_related('laptop', 'user')
    conflicting_ids = []
    in_use_data = []

    for a in active_assignments:
        a_sd = str(a.start_date); a_st = str(a.start_time)[:5]
        a_ed = str(a.end_date);   a_et = str(a.end_time)[:5]
        if ranges_overlap(start_date, start_time, end_date, end_time, a_sd, a_st, a_ed, a_et):
            conflicting_ids.append(a.laptop_id)
            in_use_data.append({
                "assignment_id": a.id, "laptop_name": a.laptop.name,
                "laptop_id": a.laptop_id, "model": a.laptop.model,
                "ram_gb": a.laptop.ram_gb, "user": a.user.name if a.user else "Unknown",
                "department": a.user.department if a.user else "—",
                "start_date": a_sd, "start_time": a_st, "end_date": a_ed, "end_time": a_et,
            })

    available_laptops = Laptop.objects.filter(status='available').exclude(id__in=conflicting_ids).order_by('name')
    available_data = [{"id": l.id, "name": l.name, "model": l.model, "ram_gb": l.ram_gb,
                       "serial": l.serial_number or "—", "location": l.location or "—"} for l in available_laptops]

    return JsonResponse({
        "available": available_data, "in_use": in_use_data,
        "total_available": len(available_data), "total_in_use": len(in_use_data),
    })


# ─────────────────────────────────────────────────────────────
# LAPTOPS IN USE AT A POINT IN TIME
# ─────────────────────────────────────────────────────────────
def laptops_in_use(request):
    query_date = request.GET.get('date', str(date.today()))
    query_time = request.GET.get('time', datetime.now().strftime('%H:%M'))
    active_assignments = Assignment.objects.filter(status='active').select_related('laptop', 'user')
    in_use_data = []
    for a in active_assignments:
        a_sd = str(a.start_date); a_st = str(a.start_time)[:5]
        a_ed = str(a.end_date);   a_et = str(a.end_time)[:5]
        try:
            a_start = datetime.strptime(f"{a_sd} {a_st}", "%Y-%m-%d %H:%M")
            a_end   = datetime.strptime(f"{a_ed} {a_et}", "%Y-%m-%d %H:%M")
            q_dt    = datetime.strptime(f"{query_date} {query_time[:5]}", "%Y-%m-%d %H:%M")
        except ValueError:
            continue
        if a_start <= q_dt <= a_end:
            in_use_data.append({
                "assignment_id": a.id, "laptop_name": a.laptop.name,
                "laptop_id": a.laptop_id, "model": a.laptop.model, "ram_gb": a.laptop.ram_gb,
                "user": a.user.name if a.user else "Unknown",
                "department": a.user.department if a.user else "—",
                "start_date": a_sd, "start_time": a_st, "end_date": a_ed, "end_time": a_et,
            })
    return JsonResponse({"in_use": in_use_data, "count": len(in_use_data)})


# ─────────────────────────────────────────────────────────────
# ASSIGN LAPTOP
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def assign_laptop(request):
    if request.method != 'POST':
        return JsonResponse({"error": "POST required"}, status=405)

    body       = json.loads(request.body)
    laptop_id  = body.get('laptop_id')
    user_id    = body.get('user_id')
    start_date = body.get('start_date', str(date.today()))
    start_time = body.get('start_time', '09:00')
    end_date   = body.get('end_date',   str(date.today()))
    end_time   = body.get('end_time',   '10:00')

    if not laptop_id:
        return JsonResponse({"success": False, "reason": "laptop_id is required"})

    try:
        with transaction.atomic():
            laptop = Laptop.objects.select_for_update().get(id=laptop_id)
            if laptop.status == 'maintenance':
                return JsonResponse({"success": False, "reason": "Laptop is under maintenance"})

            for a in Assignment.objects.filter(laptop_id=laptop_id, status='active'):
                if ranges_overlap(start_date, start_time, end_date, end_time,
                                  str(a.start_date), str(a.start_time)[:5],
                                  str(a.end_date), str(a.end_time)[:5]):
                    return JsonResponse({"success": False, "reason": f"Laptop already booked from {a.start_date} to {a.end_date}"})

            assignment = Assignment.objects.create(
                laptop_id=laptop_id, user_id=user_id if user_id else None,
                start_date=start_date, start_time=start_time,
                end_date=end_date, end_time=end_time, status='active',
            )
            laptop.status = 'in_use'
            laptop.save()

            return JsonResponse({"success": True, "assignment_id": assignment.id,
                                 "message": f"{laptop.name} assigned successfully"})
    except Laptop.DoesNotExist:
        return JsonResponse({"success": False, "reason": "Laptop not found"})


# ─────────────────────────────────────────────────────────────
# RETURN LAPTOP
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def return_laptop(request, assignment_id):
    if request.method != 'POST':
        return JsonResponse({"error": "POST required"}, status=405)
    try:
        with transaction.atomic():
            assignment = Assignment.objects.select_for_update().get(id=assignment_id, status='active')
            laptop = assignment.laptop
            assignment.status = 'completed'
            assignment.returned_at = timezone.now()
            assignment.save()
            other_active = Assignment.objects.filter(laptop_id=laptop.id, status='active').exclude(id=assignment_id).exists()
            if not other_active:
                laptop.status = 'available'
                laptop.save()
            return JsonResponse({"success": True, "message": f"{laptop.name} returned successfully"})
    except Assignment.DoesNotExist:
        return JsonResponse({"success": False, "reason": "Assignment not found or already returned"})


# ─────────────────────────────────────────────────────────────
# RELEASE OVERDUE LAPTOPS
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def release_laptops(request):
    now_dt = timezone.localtime()
    released_count = 0
    released_laptops = []
    for a in Assignment.objects.filter(status='active').select_related('laptop'):
        try:
            a_end = datetime.strptime(f"{a.end_date} {str(a.end_time)[:5]}", "%Y-%m-%d %H:%M")
        except ValueError:
            continue
        if now_dt.replace(tzinfo=None) > a_end:
            a.status = 'completed'; a.returned_at = timezone.now(); a.save()
            released_laptops.append(a.laptop_id); released_count += 1
    for lid in set(released_laptops):
        if not Assignment.objects.filter(laptop_id=lid, status='active').exists():
            Laptop.objects.filter(id=lid).update(status='available')
    return JsonResponse({"success": True, "released": released_count})


# ─────────────────────────────────────────────────────────────
# ALL LAPTOPS
# ─────────────────────────────────────────────────────────────
def all_laptops(request):
    laptops = Laptop.objects.all().order_by('name')
    data = []
    for l in laptops:
        active = Assignment.objects.filter(laptop=l, status='active').select_related('user').first()
        data.append({
            "id": l.id, "name": l.name, "model": l.model, "ram_gb": l.ram_gb,
            "serial_number": l.serial_number or "", "location": l.location or "",
            "status": l.status,
            "assignment_id": active.id if active else None,
            "assigned_to": active.user.name if active and active.user else None,
        })
    return JsonResponse({"laptops": data})


# ─────────────────────────────────────────────────────────────
# ADD LAPTOP
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def add_laptop(request):
    if request.method != 'POST':
        return JsonResponse({"error": "POST required"}, status=405)
    body = json.loads(request.body)
    name = body.get('name', '').strip(); model = body.get('model', '').strip()
    ram_gb = body.get('ram_gb'); serial_number = body.get('serial_number', '').strip()
    location = body.get('location', '').strip()
    if not name or not model or not ram_gb:
        return JsonResponse({"success": False, "reason": "Name, model and RAM are required"})
    if Laptop.objects.filter(name=name).exists():
        return JsonResponse({"success": False, "reason": "Laptop name already exists"})
    laptop = Laptop.objects.create(name=name, model=model, ram_gb=int(ram_gb),
                                   serial_number=serial_number or None, location=location or None, status='available')
    return JsonResponse({"success": True, "message": f"{laptop.name} added successfully",
                         "laptop": {"id": laptop.id, "name": laptop.name, "model": laptop.model,
                                    "ram_gb": laptop.ram_gb, "serial_number": laptop.serial_number or "",
                                    "location": laptop.location or "", "status": laptop.status}})


# ─────────────────────────────────────────────────────────────
# EDIT LAPTOP
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def edit_laptop(request, laptop_id):
    if request.method != 'PUT':
        return JsonResponse({"error": "PUT required"}, status=405)
    try:
        laptop = Laptop.objects.get(id=laptop_id)
    except Laptop.DoesNotExist:
        return JsonResponse({"success": False, "reason": "Laptop not found"})
    body = json.loads(request.body)
    laptop.name = body.get('name', laptop.name); laptop.model = body.get('model', laptop.model)
    laptop.ram_gb = body.get('ram_gb', laptop.ram_gb); laptop.serial_number = body.get('serial_number', laptop.serial_number)
    laptop.location = body.get('location', laptop.location); laptop.save()
    return JsonResponse({"success": True, "message": f"{laptop.name} updated successfully"})


# ─────────────────────────────────────────────────────────────
# UPDATE STATUS
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def update_status(request, laptop_id):
    if request.method != 'PATCH':
        return JsonResponse({"error": "PATCH required"}, status=405)
    try:
        laptop = Laptop.objects.get(id=laptop_id)
    except Laptop.DoesNotExist:
        return JsonResponse({"success": False, "reason": "Laptop not found"})
    body = json.loads(request.body)
    status = body.get('status')
    if status not in ['available', 'in_use', 'maintenance', 'with_us']:
        return JsonResponse({"success": False, "reason": "Invalid status"})
    if laptop.status == 'in_use' and status in ['maintenance', 'with_us']:
        if Assignment.objects.filter(laptop_id=laptop_id, status='active').exists():
            return JsonResponse({"success": False, "reason": "Laptop is currently assigned. Return it first."})
    laptop.status = status; laptop.save()
    return JsonResponse({"success": True, "message": f"{laptop.name} status updated to {status}"})


# ─────────────────────────────────────────────────────────────
# DELETE LAPTOP
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def delete_laptop(request, laptop_id):
    if request.method != 'DELETE':
        return JsonResponse({"error": "DELETE required"}, status=405)
    try:
        laptop = Laptop.objects.get(id=laptop_id)
    except Laptop.DoesNotExist:
        return JsonResponse({"success": False, "reason": "Laptop not found"})
    if laptop.status == 'in_use':
        return JsonResponse({"success": False, "reason": "Laptop is currently in use. Return it first."})
    name = laptop.name; laptop.delete()
    return JsonResponse({"success": True, "message": f"{name} deleted successfully"})


# ─────────────────────────────────────────────────────────────
# ALL USERS
# ─────────────────────────────────────────────────────────────
def all_users(request):
    users = User.objects.all().order_by('name')
    data = []
    for u in users:
        active = Assignment.objects.filter(user=u, status='active').select_related('laptop').first()
        data.append({
            "id": u.id, "name": u.name, "user_id": u.user_id or "",
            "phone": u.phone or "", "email": u.email, "department": u.department,
            "current_laptop": active.laptop.name if active else None,
            "current_assignment_id": active.id if active else None,
        })
    return JsonResponse({"users": data})


# ─────────────────────────────────────────────────────────────
# SEARCH USERS
# ─────────────────────────────────────────────────────────────
def search_users(request):
    q = request.GET.get('q', '').strip()
    if len(q) < 2:
        return JsonResponse({"users": []})
    users = User.objects.filter(
        Q(name__icontains=q) | Q(department__icontains=q) | Q(email__icontains=q) | Q(user_id__icontains=q)
    ).order_by('name')[:10]
    return JsonResponse({"users": [{"id": u.id, "name": u.name, "user_id": u.user_id or "",
                                    "email": u.email, "department": u.department} for u in users]})


# ─────────────────────────────────────────────────────────────
# ADD USER
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def add_user(request):
    if request.method != 'POST':
        return JsonResponse({"error": "POST required"}, status=405)
    body = json.loads(request.body)
    name = body.get('name', '').strip(); email = body.get('email', '').strip()
    department = body.get('department', '').strip()
    user_id = body.get('user_id', '').strip(); phone = body.get('phone', '').strip()
    if not name or not email or not department:
        return JsonResponse({"success": False, "reason": "Name, email and department are required"})
    if User.objects.filter(email=email).exists():
        return JsonResponse({"success": False, "reason": "Email already exists"})
    if user_id and User.objects.filter(user_id=user_id).exists():
        return JsonResponse({"success": False, "reason": "User ID already exists"})
    user = User.objects.create(name=name, email=email, department=department,
                               user_id=user_id or None, phone=phone or None)
    return JsonResponse({"success": True, "message": f"{user.name} added successfully",
                         "user": {"id": user.id, "name": user.name, "email": user.email,
                                  "department": user.department, "user_id": user.user_id or "", "phone": user.phone or ""}})


# ─────────────────────────────────────────────────────────────
# EDIT USER
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def edit_user(request, user_id):
    if request.method != 'PUT':
        return JsonResponse({"error": "PUT required"}, status=405)
    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return JsonResponse({"success": False, "reason": "User not found"})
    body = json.loads(request.body)
    user.name = body.get('name', user.name); user.email = body.get('email', user.email)
    user.department = body.get('department', user.department)
    user.user_id = body.get('user_id', user.user_id); user.phone = body.get('phone', user.phone)
    user.save()
    return JsonResponse({"success": True, "message": f"{user.name} updated successfully"})


# ─────────────────────────────────────────────────────────────
# DELETE USER
# ─────────────────────────────────────────────────────────────
@csrf_exempt
def delete_user(request, user_id):
    if request.method != 'DELETE':
        return JsonResponse({"error": "DELETE required"}, status=405)
    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return JsonResponse({"success": False, "reason": "User not found"})
    if Assignment.objects.filter(user_id=user_id, status='active').exists():
        return JsonResponse({"success": False, "reason": "User has an active assignment. Return it first."})
    name = user.name; user.delete()
    return JsonResponse({"success": True, "message": f"{name} deleted successfully"})


# ─────────────────────────────────────────────────────────────
# LAPTOP HISTORY (for Reports — filter by laptop)
# GET /api/laptops/<id>/history/
# ─────────────────────────────────────────────────────────────
def laptop_history(request, laptop_id):
    try:
        laptop = Laptop.objects.get(id=laptop_id)
    except Laptop.DoesNotExist:
        return JsonResponse({"success": False, "reason": "Laptop not found"})

    assignments = Assignment.objects.filter(laptop=laptop).select_related('user').order_by('-assigned_at')
    history = []
    for a in assignments:
        history.append({
            "id": a.id, "user": a.user.name if a.user else "Unknown",
            "department": a.user.department if a.user else "—",
            "user_id": a.user.user_id if a.user and a.user.user_id else "—",
            "start_date": str(a.start_date), "start_time": str(a.start_time)[:5],
            "end_date": str(a.end_date), "end_time": str(a.end_time)[:5],
            "status": a.status,
            "assigned_at": a.assigned_at.strftime("%d %b %Y %H:%M"),
            "returned_at": a.returned_at.strftime("%d %b %Y %H:%M") if a.returned_at else "—",
        })
    return JsonResponse({"laptop": laptop.name, "model": laptop.model, "history": history, "total": len(history)})


# ─────────────────────────────────────────────────────────────
# REPORTS
# ─────────────────────────────────────────────────────────────
def reports(request):
    history = Assignment.objects.select_related('laptop', 'user').order_by('-assigned_at')[:50]
    history_data = [{
        "id": a.id, "laptop": a.laptop.name, "model": a.laptop.model,
        "user": a.user.name if a.user else "Unknown",
        "department": a.user.department if a.user else "—",
        "start_date": str(a.start_date), "start_time": str(a.start_time)[:5],
        "end_date": str(a.end_date), "end_time": str(a.end_time)[:5],
        "status": a.status,
        "assigned_at": a.assigned_at.strftime("%d %b %Y %H:%M"),
        "returned_at": a.returned_at.strftime("%d %b %Y %H:%M") if a.returned_at else "—",
    } for a in history]

    top_laptops = Assignment.objects.values('laptop__name', 'laptop__model').annotate(count=Count('id')).order_by('-count')[:10]
    by_user     = Assignment.objects.filter(user__isnull=False).values('user__name', 'user__department').annotate(count=Count('id')).order_by('-count')[:10]
    all_laptops = Laptop.objects.all().order_by('name')
    laptops_list = [{"id": l.id, "name": l.name, "model": l.model} for l in all_laptops]

    return JsonResponse({
        "history": history_data, "top_laptops": list(top_laptops), "by_user": list(by_user),
        "laptops_list": laptops_list,
        "total_assignments": Assignment.objects.count(),
        "active_now": Assignment.objects.filter(status='active').count(),
        "completed": Assignment.objects.filter(status='completed').count(),
    })