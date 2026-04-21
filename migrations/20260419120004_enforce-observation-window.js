/* eslint-disable camelcase */

// Enforce that every daily_observations row's observation_date falls inside
// the parent experiment's test_period_start / test_period_end window.
//
// The repository layer already does this check pre-insert for good error
// messages, and getRollups() filters on the read path. This trigger closes
// the last gap: direct SQL writes, UPDATE statements that move a row out of
// window, and any future code path that bypasses the app helpers.
//
// Narrowed-window edge case: if an admin later tightens an experiment's
// window, existing observations outside the new window remain stored but
// are invisible to getRollups. That is the agreed MVP behaviour; this
// trigger does NOT retroactively invalidate them, only rejects new writes
// that would place a row outside the current window.

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    CREATE OR REPLACE FUNCTION check_observation_window()
    RETURNS trigger AS $$
    DECLARE
      exp_start date;
      exp_end   date;
    BEGIN
      SELECT test_period_start, test_period_end
        INTO exp_start, exp_end
        FROM product_experiments
       WHERE id = NEW.experiment_id;

      IF exp_start IS NULL THEN
        RAISE EXCEPTION 'experiment % not found', NEW.experiment_id
          USING ERRCODE = 'foreign_key_violation';
      END IF;

      IF NEW.observation_date < exp_start OR NEW.observation_date > exp_end THEN
        RAISE EXCEPTION
          'observation_date % is outside experiment test window (% to %)',
          NEW.observation_date, exp_start, exp_end
          USING ERRCODE = 'check_violation';
      END IF;

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);

  pgm.sql(`
    CREATE TRIGGER daily_observations_window_check
      BEFORE INSERT OR UPDATE ON daily_observations
      FOR EACH ROW EXECUTE FUNCTION check_observation_window();
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DROP TRIGGER IF EXISTS daily_observations_window_check ON daily_observations;`);
  pgm.sql(`DROP FUNCTION IF EXISTS check_observation_window();`);
};
