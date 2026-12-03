package com.hykon.iot_backend.service;

import com.hykon.iot_backend.service.AlertRules.Action;
import com.hykon.iot_backend.service.AlertRules.Open;
import com.hykon.iot_backend.service.AlertRules.Resolve;
import com.hykon.iot_backend.service.AlertRules.Snapshot;
import com.hykon.iot_backend.service.AlertRules.Type;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AlertRulesTest {

    private static Snapshot fresh(String soc, Boolean grid) {
        return new Snapshot(1L, 5, soc == null ? null : new BigDecimal(soc), grid);
    }

    @Test
    void aHealthyFreshReadingRaisesNothing() {
        assertTrue(AlertRules.decide(fresh("80", true), Set.of()).isEmpty());
    }

    @Test
    void aLowBatteryOpensOneWarningAndANearlyEmptyOneIsCritical() {
        List<Action> low = AlertRules.decide(fresh("18", true), Set.of());
        assertEquals(1, low.size());
        Open open = (Open) low.get(0);
        assertEquals(Type.BATTERY_LOW, open.type());
        assertEquals("WARNING", open.severity());
        assertEquals("Battery is low (18%).", open.message());

        assertEquals("CRITICAL", ((Open) AlertRules.decide(fresh("7", true), Set.of()).get(0)).severity());
    }

    @Test
    void anAlreadyOpenAlertIsNotRaisedAgain() {
        assertTrue(AlertRules.decide(fresh("18", false), Set.of(Type.BATTERY_LOW, Type.GRID_LOST)).isEmpty());
    }

    @Test
    void theBatteryAlertClosesOnlyAt25PercentSoItDoesNotFlicker() {
        assertTrue(AlertRules.decide(fresh("22", true), Set.of(Type.BATTERY_LOW)).isEmpty());
        assertEquals(new Resolve(1L, Type.BATTERY_LOW),
                AlertRules.decide(fresh("25", true), Set.of(Type.BATTERY_LOW)).get(0));
    }

    @Test
    void gridLossOpensAndGridReturnCloses() {
        assertEquals(Type.GRID_LOST, ((Open) AlertRules.decide(fresh("80", false), Set.of()).get(0)).type());
        assertEquals(new Resolve(1L, Type.GRID_LOST),
                AlertRules.decide(fresh("80", true), Set.of(Type.GRID_LOST)).get(0));
        assertTrue(AlertRules.decide(fresh("80", null), Set.of()).isEmpty());
    }

    @Test
    void noReadingForMoreThanTenMinutesOpensOfflineAndANewReadingClosesIt() {
        var stale = new Snapshot(1L, 12 * 60 + 5, new BigDecimal("10"), false);
        List<Action> actions = AlertRules.decide(stale, Set.of());
        assertEquals(1, actions.size());                       // old battery / grid values are not trusted
        assertEquals("No reading for 12 minutes.", ((Open) actions.get(0)).message());

        assertTrue(AlertRules.decide(stale, Set.of(Type.OFFLINE)).isEmpty());
        assertEquals(new Resolve(1L, Type.OFFLINE),
                AlertRules.decide(fresh("80", true), Set.of(Type.OFFLINE)).get(0));
    }

    @Test
    void aReadingBetweenTwoAndTenMinutesOldChangesNothing() {
        var middle = new Snapshot(1L, 300, new BigDecimal("10"), false);
        assertTrue(AlertRules.decide(middle, Set.of()).isEmpty());
        assertTrue(AlertRules.decide(middle, Set.of(Type.OFFLINE)).isEmpty());
    }
}
