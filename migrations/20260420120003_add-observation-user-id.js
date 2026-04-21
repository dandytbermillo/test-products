/* eslint-disable camelcase */

// Auth v1: attach authenticated identity to daily_observations.
//
// - Add recorded_by_user_id as a nullable FK into app_users. Legacy rows
//   written before this migration keep a NULL user_id; the compound read
//   filter in listByDate (lower(btrim(recorded_by)) = lower(btrim(caller
//   display_name)) when user_id IS NULL) preserves their visibility to the
//   same person under the new identity model.
//
// - Drop the old unique(experiment_id, observation_date, recorded_by) —
//   recorded_by becomes a mutable display-name snapshot, so uniqueness on
//   text is wrong. The real rule is one row per user per day per
//   experiment, which is unique(experiment_id, observation_date,
//   recorded_by_user_id). Postgres treats NULLs as distinct in unique
//   indexes, so legacy NULL-user-id rows do not conflict with each other or
//   with new authenticated rows. Same-slot legacy variants are cleaned up
//   on first post-auth save via the promote-with-collapse logic in
//   upsertObservation (see decision 10 in the plan).

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.addColumns("daily_observations", {
    recorded_by_user_id: {
      type: "uuid",
      references: "app_users(id)",
      onDelete: "SET NULL",
    },
  });

  pgm.dropConstraint("daily_observations", "daily_observations_unique_entry");
  pgm.createConstraint("daily_observations", "daily_observations_unique_entry_user", {
    unique: ["experiment_id", "observation_date", "recorded_by_user_id"],
  });

  pgm.createIndex("daily_observations", "recorded_by_user_id");
};

exports.down = (pgm) => {
  pgm.dropIndex("daily_observations", "recorded_by_user_id");
  pgm.dropConstraint("daily_observations", "daily_observations_unique_entry_user");
  pgm.createConstraint("daily_observations", "daily_observations_unique_entry", {
    unique: ["experiment_id", "observation_date", "recorded_by"],
  });
  pgm.dropColumns("daily_observations", ["recorded_by_user_id"]);
};
