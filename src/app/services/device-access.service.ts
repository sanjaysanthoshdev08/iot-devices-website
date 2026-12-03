
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ApiResponse } from './auth.service';

// ─── Request DTOs ─────────────────────────────────────────────────────────────
// Mirrors backend ClaimDeviceRequest.java

export interface ClaimDeviceRequest {
  deviceCode: string;
  serialNumber: string;
}

// Mirrors backend DistributorAccessRequest.java

export interface DistributorAccessRequest {
  distributorName: string;
  branchName: string;
  location: string;
  distributorCode?: string;
  branchCode?: string;
}

// ─── Response DTOs ────────────────────────────────────────────────────────────
// Mirrors backend DeviceResponse.java
// Nullable fields use `| null` to match the Java record where branch / owner
// may be absent.  `createdAt` is serialised as an ISO-8601 string by Jackson.

export interface DeviceResponse {
  id: number;
  deviceCode: string;
  serialNumber: string;
  systemName: string;
  model: string;
  branchId: number | null;
  distributorId: number | null;
  ownerUserId: number | null;
  status: string;
  createdAt: string;
  customerEmails?: string[];
  distributorName?: string | null;
  branchName?: string | null;
  distributorCode?: string | null;
  state?: string | null;
  district?: string | null;
  branchCode?: string | null;
  branchLocation?: string | null;
  distributorAdminName?: string | null;
  distributorAdminEmail?: string | null;
  branchAdminName?: string | null;
  branchAdminEmail?: string | null;
  branchPincode?: string | null;
}

// Mirrors backend DistributorAccessResponse.java

export interface DistributorAccessResponse {
  distributorId: number;
  distributorCode: string;
  distributorName: string;
  branchId: number;
  branchCode: string;
  branchName: string;
  location: string;
}

// Mirrors backend DevicePageResponse.java (Spring Page wrapper)

export interface DevicePageResponse {
  content: DeviceResponse[];
  number: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
}

// ─── API base URLs ───────────────────────────────────────────────────────────

const DEVICE_CLAIM_URL = 'http://localhost:8080/api/v1/user/devices/claim';
const DISTRIBUTOR_VERIFY_URL = 'http://localhost:8080/api/v1/distributor/access/verify';
const DEVICES_URL = 'http://localhost:8080/api/v1/devices';

/** Live fleet status for the signed-in account (Overview page). */
export interface DeviceStatusSummary {
  total: number;
  online: number;
  /** online devices with a fault or a battery under 20% (counted inside online) */
  warning: number;
  offline: number;
  /** devices that have never sent a reading */
  noData: number;
  onlineWithinSeconds: number;
}

/** Live status of one device on the System list. */
export interface DeviceConnectionStatus {
  deviceId: number;
  /** ONLINE: reading in the last 30 s; WARNING: online with a fault or low battery; OFFLINE; NO_DATA: never reported */
  status: 'ONLINE' | 'WARNING' | 'OFFLINE' | 'NO_DATA';
  lastReadingAt: string | null;
}

/** One alert (battery low, grid lost, offline). resolvedAt is null while it is still open. */
export interface DeviceAlert {
  id: number;
  deviceId: number;
  deviceCode: string;
  systemName: string;
  type: 'BATTERY_LOW' | 'GRID_LOST' | 'OFFLINE';
  severity: 'WARNING' | 'CRITICAL';
  message: string;
  openedAt: string;
  resolvedAt: string | null;
}

// ─── Service ─────────────────────────────────────────────────────────────────

@Injectable({ providedIn: 'root' })
export class DeviceAccessService {
  private readonly http = inject(HttpClient);

  /**
   * Verify (claim) a device for the current USER session.
   *
   * POST /api/v1/user/devices/claim
   *
   * The existing auth interceptor attaches the access token automatically.
   * HTTP errors (400 validation, 401 unauthenticated, 403 access denied,
   * 404 device not found, 429 rate-limited) propagate unchanged.
   */
  verifyDevice(
    request: ClaimDeviceRequest
  ): Observable<ApiResponse<DeviceResponse>> {
    return this.http.post<ApiResponse<DeviceResponse>>(
      DEVICE_CLAIM_URL,
      request
    );
  }

  /**
   * Verify distributor access for the current DISTRIBUTOR_ADMIN session.
   *
   * POST /api/v1/distributor/access/verify
   */
  verifyDistributor(
    request: DistributorAccessRequest
  ): Observable<ApiResponse<DistributorAccessResponse>> {
    return this.http.post<ApiResponse<DistributorAccessResponse>>(
      DISTRIBUTOR_VERIFY_URL,
      request
    );
  }

  /**
   * List devices visible to the authenticated user.
   *
   * GET /api/v1/devices?page={page}&size={size}
   *
   * Requires a verified session (SessionAccessPolicyService enforces this
   * on the backend).
   */
  listDevices(
    page: number = 0,
    size: number = 20
  ): Observable<ApiResponse<DevicePageResponse>> {
    const params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString());

    return this.http.get<ApiResponse<DevicePageResponse>>(
      DEVICES_URL,
      { params }
    );
  }

  /**
   * Live status of up to 100 devices (the ones on screen).
   *
   * GET /api/v1/devices/connection-status?ids=1,2,3
   */
  getConnectionStatus(ids: number[]): Observable<ApiResponse<DeviceConnectionStatus[]>> {
    return this.http.get<ApiResponse<DeviceConnectionStatus[]>>(
      `${DEVICES_URL}/connection-status`,
      { params: new HttpParams().set('ids', ids.join(',')) }
    );
  }

  /**
   * Live Online / Warning / Offline / No data counts, same visibility as the device list.
   *
   * GET /api/v1/devices/status-summary
   */
  getStatusSummary(): Observable<ApiResponse<DeviceStatusSummary>> {
    return this.http.get<ApiResponse<DeviceStatusSummary>>(`${DEVICES_URL}/status-summary`);
  }

  /**
   * Alerts for the devices this account may see (newest first).
   *
   * GET /api/v1/alerts?state=open|all&limit=50
   */
  getAlerts(state: 'open' | 'all', limit = 50): Observable<ApiResponse<DeviceAlert[]>> {
    return this.http.get<ApiResponse<DeviceAlert[]>>(
      'http://localhost:8080/api/v1/alerts',
      { params: new HttpParams().set('state', state).set('limit', String(limit)) }
    );
  }

  /**
   * CSV report of one system's readings for the last `days` days (real readings only).
   *
   * GET /api/v1/devices/{id}/telemetry/export.csv?from=&to=
   */
  downloadReadingsCsv(deviceId: number, days: number): Observable<Blob> {
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 3600 * 1000);
    const query = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
    return this.http.get(`http://localhost:8080/api/v1/devices/${deviceId}/telemetry/export.csv?${query}`, {
      responseType: 'blob',
    });
  }

  /** Number of open alerts, for the badge on the Alerts menu item. GET /api/v1/alerts/open-count */
  getAlertCount(): Observable<ApiResponse<{ open: number }>> {
    return this.http.get<ApiResponse<{ open: number }>>('http://localhost:8080/api/v1/alerts/open-count');
  }

  /**
   * Retrieve a single device by its numeric ID.
   *
   * GET /api/v1/devices/{deviceId}
   */
  getDevice(
    deviceId: number
  ): Observable<ApiResponse<DeviceResponse>> {
    return this.http.get<ApiResponse<DeviceResponse>>(
      `${DEVICES_URL}/${deviceId}`
    );
  }
}
