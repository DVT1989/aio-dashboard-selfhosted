#!/usr/bin/env python3
"""Toont het dagoverzicht van FocusTrack (ingebouwd in AIO Dashboard) als Markdown.

AIO Dashboard schrijft elke minuut een samenvatting van vandaag (en eenmalig de 14 dagen ervoor) naar
  %APPDATA%\\AIO Dashboard\\focustrack\\export\\summary-YYYY-MM-DD.json
Dit script leest die bestanden; er is geen server of poort nodig. Als ze ontbreken wordt (alleen voor
oudere installaties) nog de losse FocusTrack AI-agent op http://127.0.0.1:7601 geprobeerd.

Gebruik:
  python dagoverzicht.py                 # vandaag
  python dagoverzicht.py --date 2026-10-29
  python dagoverzicht.py --days 5        # laatste 5 dagen (vandaag meegerekend), per dag + totaal per klant
  python dagoverzicht.py --json          # ruwe JSON in plaats van Markdown
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, timedelta

LEGACY = os.environ.get("FOCUSTRACK_URL", "http://127.0.0.1:7601").rstrip("/")
STALE_SECONDS = 600     # bestand van vandaag ouder dan 10 min: AIO Dashboard draait waarschijnlijk niet


def export_dirs() -> list[str]:
    roots = [os.environ.get("APPDATA", ""), os.path.join(os.path.expanduser("~"), "AppData", "Roaming")]
    out = []
    for r in roots:
        for name in ("AIO Dashboard", "aio-dashboard"):
            p = os.path.join(r, name, "focustrack", "export")
            if r and os.path.isdir(p) and p not in out:
                out.append(p)
    return out


def load_day(d: date) -> tuple[dict | None, str]:
    """(data, bron). bron: 'bestand', 'agent' of ''."""
    for folder in export_dirs():
        f = os.path.join(folder, f"summary-{d.isoformat()}.json")
        if os.path.exists(f):
            with open(f, encoding="utf-8") as fh:
                data = json.load(fh)
            data["_age"] = time.time() - os.path.getmtime(f)
            return data, "bestand"
    try:
        url = LEGACY + "/api/ai/summary?" + urllib.parse.urlencode({"date": d.isoformat()})
        with urllib.request.urlopen(url, timeout=10) as r:
            return json.loads(r.read().decode("utf-8")), "agent"
    except Exception:
        return None, ""


def hm(minutes: int) -> str:
    h, m = divmod(int(minutes), 60)
    return f"{h}u {m:02d}m" if h else f"{m}m"


def render_day(d: dict, title: str, today: bool) -> list[str]:
    out = [f"## {title}", ""]
    t = d["totals"]
    out.append(f"**Productieve tijd:** {hm(t['productive_minutes'])}  ·  **Voor klanten:** {hm(t['customer_minutes'])}"
               f"  ·  **Niet toegewezen:** {hm(t['unassigned_minutes'])}")
    out.append("")
    if d["customers"]:
        out += ["| Klant / categorie | Tijd | Diensten (tijd) | Meest gezien |", "|---|---:|---|---|"]
        for c in d["customers"]:
            if c["minutes"] <= 0:
                continue
            svc = ", ".join(f"{s['name']} ({hm(s['minutes'])})" for s in c["services"]) or "—"
            pages = "; ".join(c["pages"][:3]) or "—"
            name = c["name"] if c["kind"] == "customer" else f"_{c['name']}_"
            out.append(f"| {name} | {hm(c['minutes'])} | {svc} | {pages} |")
        out.append("")
    if d["timeline"]:
        out += ["**Tijdlijn**", ""]
        for b in d["timeline"]:
            out.append(f"- {b['start']}–{b['end']} ({hm(b['minutes'])}) · **{b['customer']}** · {b['what']}")
        out.append("")
    notes = []
    if today and d.get("_age", 0) > STALE_SECONDS:
        notes.append(f"Dit overzicht is {int(d['_age'] // 60)} minuten oud: AIO Dashboard draait waarschijnlijk niet, dus recente activiteit ontbreekt.")
    if d["totals"]["unassigned_minutes"] >= 15:
        notes.append(f"{hm(d['totals']['unassigned_minutes'])} is nog niet aan een klant gekoppeld (Controle-scherm in FocusTrack).")
    if d["suggested_new_customers"]:
        notes.append("Mogelijke nieuwe klanten gezien: " + ", ".join(d["suggested_new_customers"]) + ".")
    if notes:
        out += ["**Let op**", ""] + [f"- {n}" for n in notes] + [""]
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="YYYY-MM-DD (standaard vandaag)")
    ap.add_argument("--days", type=int, default=1, help="aantal dagen terug tot en met --date/vandaag")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    end = date.fromisoformat(a.date) if a.date else date.today()
    days = [end - timedelta(days=i) for i in range(max(1, min(a.days, 15)) - 1, -1, -1)]
    results, missing = [], []
    for d in days:
        data, _src = load_day(d)
        (results if data else missing).append((d, data) if data else d)

    if not results:
        sys.exit("Geen FocusTrack-gegevens gevonden. Start AIO Dashboard (FocusTrack staat aan bij Instellingen > Gedrag) "
                 "of importeer je oude FocusTrack-data daar. Dagoverzichten bestaan alleen voor de laatste ~15 dagen.")

    if a.json:
        print(json.dumps({d.isoformat(): r for d, r in results}, ensure_ascii=False, indent=1))
        return

    out = ["# Tijdregistratie " + (days[0].strftime("%d-%m-%Y") if len(days) == 1
                                   else f"{days[0].strftime('%d-%m')} t/m {days[-1].strftime('%d-%m-%Y')}"), ""]
    if len(results) > 1:
        tot: dict[str, int] = {}
        for _, r in results:
            for c in r["customers"]:
                tot[c["name"]] = tot.get(c["name"], 0) + c["minutes"]
        out += ["## Totaal per klant", "", "| Klant | Tijd |", "|---|---:|"]
        out += [f"| {n} | {hm(m)} |" for n, m in sorted(tot.items(), key=lambda kv: -kv[1]) if m > 0] + [""]
    for d, r in results:
        out += render_day(r, d.strftime("%A %d-%m-%Y") if len(results) > 1 else "Overzicht", d == date.today())
    if missing:
        out += ["_Geen gegevens voor: " + ", ".join(m.strftime("%d-%m") for m in missing) + "._", ""]
    print("\n".join(out))


if __name__ == "__main__":
    main()
