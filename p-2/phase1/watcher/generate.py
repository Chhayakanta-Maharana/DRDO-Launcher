"""
Generates a source.txt test file for the visibility sensor dashboard.
Timestamps are anchored to "now" (when you run this script), so the
dashboard's Past 10 Min / Current Hour / Today / Past 12h / Past 24h
buckets will all have realistic data as soon as you open the page.

Usage:
    python generate_source.py
    (creates/overwrites source.txt in the current directory)
"""

import random
from datetime import datetime, timedelta

random.seed(42)  # reproducible output; remove this line for fresh random data each run

now = datetime.now().replace(microsecond=0)
lines = []


def visibility_at(dt):
    """Fake a plausible visibility curve: hazier overnight/early morning,
    clearer midday, with some random noise. All values are clamped to
    the sensor's 10 km ceiling."""
    hour = dt.hour + dt.minute / 60
    # Base curve: low around 4-6am (~4.5 km), peak around 2pm (~9 km)
    base = 4.5 + 4.5 * max(0, 1 - abs(hour - 14) / 10)
    noise = random.uniform(-0.8, 0.8)
    val = round(base + noise, 1)
    # Clamp to the 10 km sensor ceiling
    return min(10.0, max(0.1, val))


# 1) Dense recent data: every 2 minutes for the past 2 hours
#    (covers "Past 10 Minutes" and "Current Hour" buckets)
t = now - timedelta(hours=2)
while t <= now:
    lines.append(f"{t.strftime('%Y-%m-%d %H:%M:%S')}, {visibility_at(t)}")
    t += timedelta(minutes=2)

# 2) Medium density: every 15 minutes for the past 24 hours
#    (covers "Past 12 Hours", "Past 24 Hours", and "Today" buckets)
t = now - timedelta(hours=24)
cutoff = now - timedelta(hours=2)  # don't duplicate the dense window above
while t < cutoff:
    lines.append(f"{t.strftime('%Y-%m-%d %H:%M:%S')}, {visibility_at(t)}")
    t += timedelta(minutes=15)

# 3) Sparse older history: hourly for the past 3 days
#    (lets you test the date-picker / history query against past dates)
t = now - timedelta(days=3)
cutoff2 = now - timedelta(hours=24)
while t < cutoff2:
    lines.append(f"{t.strftime('%Y-%m-%d %H:%M:%S')}, {visibility_at(t)}")
    t += timedelta(hours=1)

# Sort chronologically (the watcher doesn't require this, but it's tidier)
lines.sort(key=lambda l: l.split(",")[0])

with open("source.txt", "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")

print(f"Wrote {len(lines)} rows to source.txt")
print(f"Time range: {lines[0].split(',')[0]}  ->  {lines[-1].split(',')[0]}")
print(f"Anchor 'now' used: {now.strftime('%Y-%m-%d %H:%M:%S')}")