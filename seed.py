"""
Create a demo project with sample categories and athletes, useful for trying
out the app without manually entering data first.

Usage: python seed.py ["Project Name"]
"""

import sys

from app import create_app
import services.project_service as project_service
import services.category_service as category_service
import services.athlete_service as athlete_service


def seed_data(project_name="Demo Race"):
    app = create_app()

    with app.app_context():
        if project_name in project_service.list_projects():
            print(f"Project '{project_name}' already exists - opening it instead of recreating.")
            project_service.open_project(project_name)
        else:
            project_service.create_project(
                name=project_name,
                race_type="Mountain Bike",
                organizer="Demo Organizer",
                city="Demo City",
                description="Sample project created by seed.py",
            )

        elite_men = category_service.create_category(name="Elite Men", laps=3, start_time="09:00")
        women = category_service.create_category(name="Women", laps=3, start_time="09:02")
        masters = category_service.create_category(name="Masters", laps=2, start_time="09:00")

        sample_athletes = [
            (101, "Ahmet", "Yilmaz", "Team A", elite_men.id),
            (102, "Mehmet", "Demir", "Team A", elite_men.id),
            (201, "Ayse", "Kaya", "Team B", women.id),
            (301, "Can", "Celik", "Team C", masters.id),
        ]

        for bib, first_name, last_name, team, category_id in sample_athletes:
            try:
                athlete_service.create_athlete(bib, first_name, last_name, team=team, category_id=category_id)
            except athlete_service.AthleteError as exc:
                print(f"Skipping bib {bib}: {exc}")

        print(f"Project '{project_name}' seeded successfully!")


if __name__ == "__main__":
    name = sys.argv[1] if len(sys.argv) > 1 else "Demo Race"
    seed_data(name)
