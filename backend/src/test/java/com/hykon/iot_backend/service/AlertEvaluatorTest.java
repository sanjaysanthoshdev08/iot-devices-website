package com.hykon.iot_backend.service;

import com.hykon.iot_backend.repository.DeviceAlertStore;
import com.hykon.iot_backend.service.AlertRules.Snapshot;
import com.hykon.iot_backend.service.AlertRules.Type;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AlertEvaluatorTest {

    private final DeviceAlertStore store = mock(DeviceAlertStore.class);
    private final AlertEmailSender email = mock(AlertEmailSender.class);
    private final AlertEvaluator evaluator = new AlertEvaluator(store, email);

    @Test
    void aNewLowBatteryAlertIsStoredAndTheCustomerIsToldOnce() {
        when(store.openTypesByDevice()).thenReturn(Map.of());
        when(store.latestSnapshots()).thenReturn(List.of(new Snapshot(7L, 4, new BigDecimal("15"), true)));
        when(store.open(eq(7L), eq(Type.BATTERY_LOW), eq("WARNING"), anyString())).thenReturn(Optional.of(99L));

        assertEquals(1, evaluator.evaluateOnce());

        verify(email).alertOpened(7L, 99L, "Battery is low (15%).");
    }

    @Test
    void anAlertThatIsAlreadyOpenIsNotStoredOrEmailedAgain() {
        when(store.openTypesByDevice()).thenReturn(Map.of(7L, EnumSet.of(Type.BATTERY_LOW)));
        when(store.latestSnapshots()).thenReturn(List.of(new Snapshot(7L, 4, new BigDecimal("15"), true)));

        assertEquals(0, evaluator.evaluateOnce());

        verify(store, never()).open(anyLong(), org.mockito.ArgumentMatchers.any(), anyString(), anyString());
        verify(email, never()).alertOpened(anyLong(), anyLong(), anyString());
    }

    @Test
    void whenTheProblemClearsTheAlertIsClosed() {
        when(store.openTypesByDevice()).thenReturn(Map.of(7L, EnumSet.of(Type.GRID_LOST)));
        when(store.latestSnapshots()).thenReturn(List.of(new Snapshot(7L, 4, new BigDecimal("80"), true)));

        evaluator.evaluateOnce();

        verify(store).resolve(7L, Type.GRID_LOST);
    }

    @Test
    void anAlertAnotherCheckAlreadyOpenedIsNotEmailedByThisOne() {
        when(store.openTypesByDevice()).thenReturn(Map.of());
        when(store.latestSnapshots()).thenReturn(List.of(new Snapshot(7L, 4, new BigDecimal("80"), false)));
        when(store.open(eq(7L), eq(Type.GRID_LOST), anyString(), anyString())).thenReturn(Optional.empty());

        evaluator.evaluateOnce();

        verify(email, never()).alertOpened(anyLong(), anyLong(), anyString());
    }
}
