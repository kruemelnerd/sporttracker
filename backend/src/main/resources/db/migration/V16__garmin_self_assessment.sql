ALTER TABLE activity
    ADD COLUMN garmin_workout_feel INTEGER,
    ADD COLUMN garmin_perceived_effort INTEGER,
    ADD CONSTRAINT activity_garmin_workout_feel_check
        CHECK (garmin_workout_feel IS NULL OR garmin_workout_feel IN (0, 25, 50, 75, 100)),
    ADD CONSTRAINT activity_garmin_perceived_effort_check
        CHECK (garmin_perceived_effort IS NULL OR garmin_perceived_effort BETWEEN 1 AND 10);
