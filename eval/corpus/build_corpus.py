"""
Builds the evaluation corpus: three short, entirely fictional documents in the
three formats DocMind ingests (PDF with pages, DOCX, Markdown).

    pip install reportlab python-docx
    python eval/corpus/build_corpus.py
"""
from pathlib import Path

from docx import Document as Docx
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

HERE = Path(__file__).parent

HANDBOOK = [
    ("Welcome to Northwind Trails", [
        "Northwind Trails Outdoor Co. designs and sells hiking and camping gear. The company was founded in 2011 in Pune and now has 240 employees across three offices: Pune, Bengaluru and Lisbon.",
        "This handbook explains how we work together. If a policy here conflicts with your employment contract, your contract takes priority.",
        "Core working hours are 10:00 to 16:00 local time, Monday to Friday. Outside core hours you may arrange your schedule freely, as long as you work 40 hours per week.",
        "Questions about this handbook go to the People Team at people@northwind-trails.example.",
    ]),
    ("Leave and time off", [
        "Every full-time employee receives 24 days of paid annual leave per calendar year. Part-time employees receive leave in proportion to their contracted hours.",
        "Up to 5 unused annual leave days can be carried over into the next year. Carried-over days must be used before 31 March, after which they expire.",
        "Sick leave is paid for up to 12 days per year. For absences longer than 3 consecutive days, a doctor's note is required.",
        "Parents receive 26 weeks of paid parental leave for the primary caregiver and 6 weeks for the secondary caregiver. Parental leave must be requested at least 8 weeks in advance.",
        "Leave requests are submitted in the TrailDesk app and approved by your direct manager within 3 working days.",
    ]),
    ("Expenses and travel", [
        "Business expenses are reimbursed when submitted in TrailDesk within 30 days of purchase, with a photo of the receipt attached.",
        "The daily meal allowance during business travel is INR 2,500 in India and EUR 45 in Portugal.",
        "Economy class is the default for flights. Business class is allowed only for flights longer than 8 hours and needs approval from a director.",
        "Hotel bookings must go through the company travel partner, Compass Travel. Personal hotel bookings are reimbursed only with prior written approval.",
        "Reimbursements are paid with the next monthly salary, provided the claim is approved by the 20th of the month.",
    ]),
    ("Remote work and equipment", [
        "Employees may work remotely up to 3 days per week. Teams agree on at least one shared office day, called Basecamp Day, which is Wednesday for most teams.",
        "New employees receive a laptop, a monitor and a one-time home office budget of INR 30,000 (EUR 350 in Lisbon) for a desk, chair or other equipment.",
        "Company laptops must use full-disk encryption and automatic screen lock after 5 minutes. Lost or stolen devices must be reported to IT within 24 hours at it-help@northwind-trails.example.",
        "Working from another country for more than 14 days per year requires approval from the People Team, because of tax and visa rules.",
    ]),
    ("Safety and conduct", [
        "Everyone who joins a field test of our gear must complete the Trail Safety course first. The course takes about 2 hours and is renewed every 2 years.",
        "Field tests above 4,000 metres altitude always require a certified mountain guide and at least 3 participants.",
        "We do not tolerate harassment or discrimination. Concerns can be raised with your manager, the People Team, or anonymously through the SafeVoice hotline.",
        "Gifts from suppliers worth more than INR 5,000 must be declined or reported to the finance team.",
    ]),
]

BATTERY_MD = """# Aurora H5 Home Battery - User Guide

## Overview

The Aurora H5 stores solar energy during the day so you can use it in the evening or during a power cut. Each H5 module stores 5.2 kWh of usable energy. Up to four modules can be stacked, for a maximum of 20.8 kWh.

The battery uses lithium iron phosphate (LFP) cells, which are rated for 6,000 full charge cycles. Continuous output power is 3.6 kW, with a peak of 5 kW for 10 seconds to start motors such as pumps.

## Installation

The H5 must be installed by a certified Aurora installer. It can be mounted on a wall or placed on the floor using the Aurora floor stand.

Install the battery indoors or in a sheltered outdoor area. The operating temperature range is -10 °C to 50 °C. Charging stops automatically below 0 °C to protect the cells.

Keep at least 30 cm of free space on each side of the battery for ventilation. Do not install it in a bedroom or next to a gas boiler.

## The Aurora app

Pair the battery with the Aurora app using Bluetooth during setup, then connect it to your home Wi-Fi. The app works with 2.4 GHz Wi-Fi networks only; 5 GHz networks are not supported.

In the app you can choose between three modes. Self-Use mode stores solar energy and uses it at night. Backup mode keeps the battery at least 80% full for power cuts. Time-of-Use mode charges from the grid when electricity is cheapest.

Firmware updates install automatically between 02:00 and 04:00 when the battery is connected to Wi-Fi.

## Status light

A steady green light means the battery is working normally. A slowly pulsing blue light means it is charging. A flashing amber light means a warning; check the app for the error code. A steady red light means the battery has shut down for safety; contact your installer.

## Error codes

E-101: Battery temperature too high. The battery reduces power until it cools down. Check that the ventilation space is clear.

E-204: Lost connection to the inverter. Check the communication cable between the battery and the inverter, then restart both devices.

E-317: Cell voltage imbalance. The battery will try to rebalance automatically within 24 hours. If the error stays longer, contact your installer.

E-450: Wi-Fi connection lost. The battery keeps working normally, but the app shows no live data until the connection is restored.

## Maintenance and warranty

The H5 needs no regular maintenance. Wipe the case with a dry cloth; never use water or cleaning sprays.

Aurora provides a 10-year warranty that guarantees at least 70% of the original capacity after 10 years or 6,000 cycles, whichever comes first. The warranty is void if the battery is opened or installed by a non-certified installer.

To register your warranty, scan the QR code on the side of the battery within 60 days of installation.
"""

CAFE_FAQ = [
    ("Opening hours", "Greenleaf Cafe is open from 07:30 to 21:00 on weekdays and from 08:30 to 22:00 on weekends. We are closed on 1 January and 25 December."),
    ("Reservations", "We take reservations for groups of 6 or more people, up to 14 days ahead, by phone only. Smaller groups are seated on a walk-in basis."),
    ("Dietary options", "All our bread is baked in-house. Every dish on the menu has a vegan option, and gluten-free bread costs an extra INR 60. Our kitchen handles nuts, so we cannot guarantee any dish is nut-free."),
    ("Loyalty card", "Collect one stamp for every hot drink. After 9 stamps, your 10th hot drink is free. Stamps expire 12 months after they are collected."),
    ("Wi-Fi and laptops", "Free Wi-Fi is available for 2 hours per visit. Laptops are welcome on weekdays, but on weekends the large tables are reserved for groups between 11:00 and 15:00."),
]


def build_pdf(path: Path) -> None:
    styles = getSampleStyleSheet()
    story = [Paragraph("Northwind Trails Employee Handbook (2026 edition)", styles["Title"])]
    for i, (heading, paragraphs) in enumerate(HANDBOOK):
        if i:
            story.append(PageBreak())
        story.append(Paragraph(heading, styles["Heading1"]))
        for p in paragraphs:
            story.append(Paragraph(p, styles["BodyText"]))
            story.append(Spacer(1, 8))
    SimpleDocTemplate(str(path), pagesize=A4, title="Northwind Trails Employee Handbook").build(story)


def build_docx(path: Path) -> None:
    doc = Docx()
    doc.add_heading("Greenleaf Cafe - Frequently Asked Questions", level=1)
    for q, a in CAFE_FAQ:
        doc.add_heading(q, level=2)
        doc.add_paragraph(a)
    doc.save(str(path))


if __name__ == "__main__":
    build_pdf(HERE / "northwind-handbook.pdf")
    build_docx(HERE / "greenleaf-cafe-faq.docx")
    (HERE / "aurora-h5-guide.md").write_text(BATTERY_MD, encoding="utf-8")
    print("Corpus written to", HERE)
