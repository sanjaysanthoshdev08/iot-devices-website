package com.hykon.iot_backend.service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * When to open and close an alert. Pure rules, no database, so they are easy to test.
 *
 * - OFFLINE: no reading for more than 10 minutes; closes when a reading arrives again.
 * - BATTERY_LOW: charge below 20% (CRITICAL below 10%); closes at 25% or more (so it does not flicker).
 * - GRID_LOST: the grid is reported absent; closes when it is present again.
 * Battery and grid are judged only from a fresh reading (under 2 minutes old).
 */
public final class AlertRules {

    public static final long OFFLINE_AFTER_SECONDS = 600;
    public static final long FRESH_WITHIN_SECONDS = 120;
    public static final int LOW_BATTERY_PERCENT = 20;
    public static final int CRITICAL_BATTERY_PERCENT = 10;
    public static final int BATTERY_OK_PERCENT = 25;

    public enum Type { BATTERY_LOW, GRID_LOST, OFFLINE }

    /** The newest reading of one device (soc and gridPresent may be unknown). */
    public record Snapshot(long deviceId, double ageSeconds, BigDecimal batterySocPercent, Boolean gridPresent) {}

    public sealed interface Action permits Open, Resolve {}
    public record Open(long deviceId, Type type, String severity, String message) implements Action {}
    public record Resolve(long deviceId, Type type) implements Action {}

    private AlertRules() {}

    public static List<Action> decide(Snapshot s, Set<Type> open) {
        List<Action> actions = new ArrayList<>();

        if (s.ageSeconds() > OFFLINE_AFTER_SECONDS) {
            if (!open.contains(Type.OFFLINE)) {
                long minutes = (long) (s.ageSeconds() / 60);
                actions.add(new Open(s.deviceId(), Type.OFFLINE, "WARNING",
                        "No reading for " + minutes + " minutes."));
            }
        } else if (s.ageSeconds() < FRESH_WITHIN_SECONDS && open.contains(Type.OFFLINE)) {
            actions.add(new Resolve(s.deviceId(), Type.OFFLINE));
        }

        if (s.ageSeconds() < FRESH_WITHIN_SECONDS) {
            BigDecimal soc = s.batterySocPercent();
            if (soc != null) {
                boolean low = soc.compareTo(BigDecimal.valueOf(LOW_BATTERY_PERCENT)) < 0;
                boolean ok = soc.compareTo(BigDecimal.valueOf(BATTERY_OK_PERCENT)) >= 0;
                if (low && !open.contains(Type.BATTERY_LOW)) {
                    boolean critical = soc.compareTo(BigDecimal.valueOf(CRITICAL_BATTERY_PERCENT)) < 0;
                    actions.add(new Open(s.deviceId(), Type.BATTERY_LOW, critical ? "CRITICAL" : "WARNING",
                            "Battery is low (" + soc.stripTrailingZeros().toPlainString() + "%)."));
                } else if (ok && open.contains(Type.BATTERY_LOW)) {
                    actions.add(new Resolve(s.deviceId(), Type.BATTERY_LOW));
                }
            }

            Boolean grid = s.gridPresent();
            if (grid != null) {
                if (!grid && !open.contains(Type.GRID_LOST)) {
                    actions.add(new Open(s.deviceId(), Type.GRID_LOST, "WARNING",
                            "Grid power lost. Running on battery."));
                } else if (grid && open.contains(Type.GRID_LOST)) {
                    actions.add(new Resolve(s.deviceId(), Type.GRID_LOST));
                }
            }
        }
        return actions;
    }
}
