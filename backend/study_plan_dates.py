"""The application, rather than the model, owns the study calendar."""
from datetime import date, datetime, timedelta, timezone


def study_dates(exam_date, utc_offset_minutes=330, today=None):
    today = today or datetime.now(timezone(timedelta(minutes=utc_offset_minutes))).date()
    end = date.fromisoformat(exam_date)
    count = (end - today).days
    if count <= 0:
        raise ValueError("No full study days remain before this exam. Choose a future exam date.")
    return [(today + timedelta(days=i)).isoformat() for i in range(count)]


def validate_schedule(plan, dates, daily_hours):
    if not isinstance(plan, dict) or type(plan.get("total_days")) is not int or plan["total_days"] != len(dates):
        raise ValueError(f"The plan must contain exactly {len(dates)} study days.")
    days = plan.get("days")
    if not isinstance(days, list) or len(days) != len(dates):
        raise ValueError(f"Expected exactly {len(dates)} daily entries.")
    if not isinstance(plan.get("daily_hours"), (int, float)) or isinstance(plan["daily_hours"], bool) or abs(plan["daily_hours"] - daily_hours) > 0.001:
        raise ValueError("The plan must respect the selected daily hours.")
    for number, (day, calendar_date) in enumerate(zip(days, dates), 1):
        if not isinstance(day, dict) or type(day.get("day_number")) is not int or day["day_number"] != number:
            raise ValueError("Study days must be consecutive and numbered from 1.")
        if day.get("date", calendar_date) != calendar_date:
            raise ValueError("A study day falls outside the available preparation dates.")
        if not isinstance(day.get("activities"), list) or not day["activities"] or not all(isinstance(a, str) and a.strip() for a in day["activities"]):
            raise ValueError("Each study day needs clear activities.")
        if not isinstance(day.get("focus_topics"), list) or not all(isinstance(t, str) for t in day["focus_topics"]):
            raise ValueError("Each day needs a valid topic list.")
        day["date"] = calendar_date
        day["date_label"] = f"Day {number} · {date.fromisoformat(calendar_date).strftime('%d %b %Y')}"
    return plan
