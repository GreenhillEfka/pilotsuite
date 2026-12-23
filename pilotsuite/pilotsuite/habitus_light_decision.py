"""Common reviewed threshold for a manual-light proposal, never an action."""


def recommend_added_light(*, training_hit_days, holdout_manual, qualified_manual,
                          total, holdout_is_latest):
    """Two distinct training hit days, positive latest holdout, >=75% evidence."""
    return bool(len(training_hit_days) >= 2 and holdout_manual is True
                and 4 * qualified_manual >= 3 * total
                and holdout_is_latest is True)
