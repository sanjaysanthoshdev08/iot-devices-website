import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiResponse } from './auth.service';
import { DeviceResponse } from './device-access.service';

// ─── Management & Admin Request DTOs ──────────────────────────────────────────

export interface RegisterDeviceManagementRequest {
  deviceCode: string;
  serialNumber: string;
  systemName: string;
  model?: string | null;
  branchId?: number | null;
  distributorCode?: string;
  branchCode?: string;
  distributorId?: number | null;
}

export interface RegistrationBranchOption {
  id: number;
  name: string;
  branchCode: string;
  location: string;
  address?: string | null;
  pincode?: string | null;
}

export interface RegistrationDistributorOption {
  id: number;
  name: string;
  distributorCode: string;
  state?: string | null;
  district?: string | null;
  branches: RegistrationBranchOption[];
}

export interface RegistrationOptions {
  distributors: RegistrationDistributorOption[];
}

export interface RecordDevicePurchaseRequest {
  deviceId: number;
  customerUserId?: number;
  customerEmail?: string;
  purchaseReference: string;
}

export interface CreateBranchWithAdminRequest {
  branchCode: string;
  branchName: string;
  location: string;
  address?: string;
  distributorCode?: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  confirmPassword: string;
  pincode?: string;
}

export interface CreateDistributorAdminRequest {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface CreateDistributorWithLoginRequest {
  distributorCode: string;
  name: string;
  state?: string;
  district?: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface DistributorAdminOption {
  id: number;
  name: string;
  email: string;
}

export interface CreateDistributorRequest {
  distributorCode: string;
  name: string;
  administratorUserId: number;
  branchCode?: string;
  branchName?: string;
  location?: string;
  address?: string;
  state?: string;
  district?: string;
  pincode?: string;
}

// ─── Management & Admin Response DTOs ─────────────────────────────────────────

export interface DevicePurchaseResponse {
  id: number;
  deviceId: number;
  deviceCode: string;
  customerUserId: number;
  recordedByUserId: number;
  purchaseReference: string;
  status: string;
  claimedAt: string | null;
  createdAt: string;
}

export interface DistributorAdminResponse {
  id: number;
  name: string;
  email: string;
  role: string;
  status: string;
  createdAt: string;
}

export interface DistributorResponse {
  id: number;
  distributorCode: string;
  name: string;
  administratorUserId: number;
  status: string;
  branchId: number;
  branchCode: string;
  branchName: string;
  location: string;
  branchStatus: string;
}

export interface AuthorizeCustomerRequest {
  customerEmail: string;
}

export interface DirectoryAuthorizedCustomer {
  userId: number;
  email: string;
  isPrimaryOwner: boolean;
}

export interface DirectoryDevice {
  id: number;
  deviceCode: string;
  serialNumber: string;
  systemName?: string;
  model: string;
  status: string;
  customerEmails?: string[];
  authorizedCustomers?: DirectoryAuthorizedCustomer[];
}

export interface DirectoryBranch {
  id: number;
  branchCode: string;
  name: string;
  location: string;
  status: string;
  devices: DirectoryDevice[];
  pincode?: string | null;
  branchAdminName?: string | null;
  branchAdminEmail?: string | null;
}

export interface DirectoryDistributorAdmin {
  id: number;
  name: string;
  email: string;
  role: string;
  status: string;
}

export interface DirectoryDistributor {
  id: number;
  distributorCode: string;
  name: string;
  status: string;
  administrator: DirectoryDistributorAdmin | null;
  branches: DirectoryBranch[];
  state?: string | null;
  district?: string | null;
}

/** Shown to an administrator once, when a device key is issued. */
export interface IssuedDeviceKey {
  keyId: string;
  deviceId: number;
  deviceCode: string;
  secret: string;
}

/** Shown to an administrator once, when an activation code is created. */
export interface DeviceActivationCode {
  deviceCode: string;
  activationCode: string;
  expiresAt: string;
}

/** Result of deleting a branch or distributor. */
export interface DeleteRecordResult {
  message: string;
  loginRemoved: boolean;
  loginDisabled: boolean;
}

/** The website contact (enquiry) form. */
export interface ContactEnquiryRequest {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  message: string;
}

/** An enquiry as the HYKON administrator sees it. */
export interface ContactEnquiry {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  message: string;
  status: 'NEW' | 'HANDLED';
  createdAt: string;
}

export interface EnquiryPage {
  content: ContactEnquiry[];
  totalElements: number;
}

// ─── Endpoints ────────────────────────────────────────────────────────────────

const REGISTER_DEVICE_URL = 'http://localhost:8080/api/v1/management/devices';
const RECORD_PURCHASE_URL = 'http://localhost:8080/api/v1/management/device-purchases';
const CREATE_DIST_ADMIN_URL = 'http://localhost:8080/api/v1/admin/distributor-admins';
const CREATE_DISTRIBUTOR_URL = 'http://localhost:8080/api/v1/admin/distributors';
const DISTRIBUTOR_DIRECTORY_URL = 'http://localhost:8080/api/v1/admin/distributors';

@Injectable({ providedIn: 'root' })
export class ManagementService {
  private readonly http = inject(HttpClient);

  /**
   * Register a new hardware device.
   * Accessible by: HYKON_ADMIN, DISTRIBUTOR_ADMIN (verified session)
   * POST /api/v1/management/devices
   */
  registerDevice(
    request: RegisterDeviceManagementRequest
  ): Observable<ApiResponse<DeviceResponse>> {
    return this.http.post<ApiResponse<DeviceResponse>>(REGISTER_DEVICE_URL, request);
  }

  /**
   * Record customer purchase eligibility for a registered device.
   * Accessible by: HYKON_ADMIN, DISTRIBUTOR_ADMIN (verified session)
   * POST /api/v1/management/device-purchases
   */
  recordDevicePurchase(
    request: RecordDevicePurchaseRequest
  ): Observable<ApiResponse<DevicePurchaseResponse>> {
    return this.http.post<ApiResponse<DevicePurchaseResponse>>(RECORD_PURCHASE_URL, request);
  }

  /**
   * Provision a distributor administrator account.
   * Accessible by: HYKON_ADMIN only
   * POST /api/v1/admin/distributor-admins
   */
  createDistributorAdmin(
    request: CreateDistributorAdminRequest
  ): Observable<ApiResponse<DistributorAdminResponse>> {
    return this.http.post<ApiResponse<DistributorAdminResponse>>(CREATE_DIST_ADMIN_URL, request);
  }

  /**
   * Provision a distributor organization and its initial branch, linked to an administrator account.
   * Accessible by: HYKON_ADMIN only
   * POST /api/v1/admin/distributors
   */
  createDistributor(
    request: CreateDistributorRequest
  ): Observable<ApiResponse<DistributorResponse>> {
    return this.http.post<ApiResponse<DistributorResponse>>(CREATE_DISTRIBUTOR_URL, request);
  }

  /**
   * Retrieve the complete distributor hierarchy directory.
   * Accessible by: HYKON_ADMIN only
   * GET /api/v1/admin/distributors
   * Returns ApiResponse whose data field is a JSON array of DirectoryDistributor objects.
   */
  getDistributorDirectory(): Observable<ApiResponse<DirectoryDistributor[]>> {
    return this.http.get<ApiResponse<DirectoryDistributor[]>>(DISTRIBUTOR_DIRECTORY_URL);
  }

  /**
   * Create a branch together with its dedicated BRANCH_ADMIN login.
   * HYKON_ADMIN: pass the distributorId.  DISTRIBUTOR_ADMIN: pass null (own distributor).
   * POST /api/v1/admin/distributors/{id}/branch-with-admin  |  POST /api/v1/distributor/branches
   */
  createBranchWithAdmin(
    distributorId: number | null,
    request: CreateBranchWithAdminRequest
  ): Observable<ApiResponse<DirectoryBranch>> {
    const url = distributorId === null
      ? 'http://localhost:8080/api/v1/distributor/branches'
      : `${DISTRIBUTOR_DIRECTORY_URL}/${distributorId}/branch-with-admin`;
    return this.http.post<ApiResponse<DirectoryBranch>>(url, request);
  }

  /**
   * Read-only directory of every registered distributor (Distributor Admin's Accounts page).
   * GET /api/v1/distributor/directory
   */
  getDistributorDirectoryForViewer(): Observable<ApiResponse<DirectoryDistributor[]>> {
    return this.http.get<ApiResponse<DirectoryDistributor[]>>('http://localhost:8080/api/v1/distributor/directory');
  }

  /**
   * Overseeing Distributor Admin: create a distributor organization together with its own login.
   * POST /api/v1/distributor/distributors
   */
  createDistributorWithLogin(
    request: CreateDistributorWithLoginRequest
  ): Observable<ApiResponse<DistributorResponse>> {
    return this.http.post<ApiResponse<DistributorResponse>>(
      'http://localhost:8080/api/v1/distributor/distributors', request);
  }

  /** Overseeing Distributor Admin: distributor logins available when registering a distributor. */
  listDistributorLogins(): Observable<ApiResponse<DistributorAdminOption[]>> {
    return this.http.get<ApiResponse<DistributorAdminOption[]>>('http://localhost:8080/api/v1/distributor/logins');
  }

  /** Overseeing Distributor Admin: register a distributor organization with its initial branch. */
  registerDistributorAsOverseer(
    request: CreateDistributorRequest
  ): Observable<ApiResponse<DistributorResponse>> {
    return this.http.post<ApiResponse<DistributorResponse>>(
      'http://localhost:8080/api/v1/distributor/distributors/register', request);
  }

  /**
   * Distributor admin logins that are not yet assigned to a distributor organization.
   * GET /api/v1/admin/distributor-admins/available  (HYKON_ADMIN only)
   */
  listAvailableDistributorAdmins(): Observable<ApiResponse<DistributorAdminOption[]>> {
    return this.http.get<ApiResponse<DistributorAdminOption[]>>(`${CREATE_DIST_ADMIN_URL}/available`);
  }

  /**
   * Distributors and branches the signed-in admin may pick from (searchable dropdowns).
   * GET /api/v1/management/devices/options
   */
  getRegistrationOptions(): Observable<ApiResponse<RegistrationOptions>> {
    return this.http.get<ApiResponse<RegistrationOptions>>(`${REGISTER_DEVICE_URL}/options`);
  }

  /**
   * HYKON_ADMIN: create a branch + branch admin, identifying the distributor by its code.
   * POST /api/v1/admin/branches
   */
  createBranchByCode(
    request: CreateBranchWithAdminRequest
  ): Observable<ApiResponse<DirectoryBranch>> {
    return this.http.post<ApiResponse<DirectoryBranch>>('http://localhost:8080/api/v1/admin/branches', request);
  }

  /**
   * Authorize an additional customer for a device (up to 3 total).
   * Accessible by: HYKON_ADMIN, DISTRIBUTOR_ADMIN (verified session)
   * POST /api/v1/management/devices/{deviceId}/customers
   */
  authorizeDeviceCustomer(
    deviceId: number | string,
    customerEmail: string
  ): Observable<ApiResponse<DeviceResponse>> {
    return this.http.post<ApiResponse<DeviceResponse>>(
      `${REGISTER_DEVICE_URL}/${deviceId}/customers`,
      { customerEmail }
    );
  }

  /** Edit a device's name and model. POST /api/v1/management/devices/{id}/details */
  updateDeviceDetails(
    deviceId: number | string, details: { systemName: string; model: string | null }
  ): Observable<ApiResponse<DeviceResponse>> {
    return this.http.post<ApiResponse<DeviceResponse>>(`${REGISTER_DEVICE_URL}/${deviceId}/details`, details);
  }

  /** Activate or deactivate a device. POST /api/v1/management/devices/{id}/status */
  setDeviceStatus(deviceId: number | string, status: 'ACTIVE' | 'INACTIVE'): Observable<ApiResponse<DeviceResponse>> {
    return this.http.post<ApiResponse<DeviceResponse>>(`${REGISTER_DEVICE_URL}/${deviceId}/status`, { status });
  }

  /** HYKON admin: permanently delete an inactive device. DELETE /api/v1/admin/devices/{id} */
  deleteDevice(deviceId: number | string): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`http://localhost:8080/api/v1/admin/devices/${deviceId}`);
  }

  /** HYKON admin: edit a distributor. PUT /api/v1/admin/distributors/{id} */
  updateDistributor(
    id: number, body: { name: string; state: string | null; district: string | null }
  ): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${DISTRIBUTOR_DIRECTORY_URL}/${id}`, body);
  }

  /** HYKON admin: switch a distributor ACTIVE / INACTIVE (nothing is deleted). POST /api/v1/admin/distributors/{id}/status */
  setDistributorStatus(id: number, status: 'ACTIVE' | 'INACTIVE'): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${DISTRIBUTOR_DIRECTORY_URL}/${id}/status`, { status });
  }

  /** HYKON admin: switch a branch ACTIVE / INACTIVE (nothing is deleted). POST /api/v1/admin/branches/{id}/status */
  setBranchStatus(id: number, status: 'ACTIVE' | 'INACTIVE'): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`http://localhost:8080/api/v1/admin/branches/${id}/status`, { status });
  }

  /** HYKON admin: delete an empty distributor. DELETE /api/v1/admin/distributors/{id} */
  deleteDistributor(id: number): Observable<ApiResponse<DeleteRecordResult>> {
    return this.http.delete<ApiResponse<DeleteRecordResult>>(`${DISTRIBUTOR_DIRECTORY_URL}/${id}`);
  }

  /** HYKON admin: edit a branch. PUT /api/v1/admin/branches/{id} */
  updateBranch(
    id: number, body: { name: string; location: string; address: string | null; pincode: string | null }
  ): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`http://localhost:8080/api/v1/admin/branches/${id}`, body);
  }

  /** HYKON admin: delete a branch that has no devices. DELETE /api/v1/admin/branches/{id} */
  deleteBranch(id: number): Observable<ApiResponse<DeleteRecordResult>> {
    return this.http.delete<ApiResponse<DeleteRecordResult>>(`http://localhost:8080/api/v1/admin/branches/${id}`);
  }

  /** Public: send a message from the website contact form. POST /api/v1/public/enquiries */
  sendEnquiry(request: ContactEnquiryRequest): Observable<ApiResponse<null>> {
    return this.http.post<ApiResponse<null>>('http://localhost:8080/api/v1/public/enquiries', request);
  }

  /** HYKON admin: newest enquiries first. GET /api/v1/admin/enquiries */
  listEnquiries(page = 0, size = 20): Observable<ApiResponse<EnquiryPage>> {
    return this.http.get<ApiResponse<EnquiryPage>>(
      `http://localhost:8080/api/v1/admin/enquiries?page=${page}&size=${size}`);
  }

  /** HYKON admin: mark an enquiry as handled. POST /api/v1/admin/enquiries/{id}/handled */
  markEnquiryHandled(id: number): Observable<ApiResponse<ContactEnquiry>> {
    return this.http.post<ApiResponse<ContactEnquiry>>(
      `http://localhost:8080/api/v1/admin/enquiries/${id}/handled`, {});
  }

  /**
   * Issue (or replace) the ESP32 device key. The secret is returned once and a previous key stops working.
   * POST /api/v1/management/devices/{deviceId}/telemetry-credential
   */
  issueDeviceKey(deviceId: number | string): Observable<ApiResponse<IssuedDeviceKey>> {
    return this.http.post<ApiResponse<IssuedDeviceKey>>(
      `${REGISTER_DEVICE_URL}/${deviceId}/telemetry-credential`, {}
    );
  }

  /**
   * Create a one-time activation code so the ESP32 can get its own key. Shown once.
   * POST /api/v1/management/devices/{deviceId}/activation-code
   */
  createActivationCode(deviceId: number | string): Observable<ApiResponse<DeviceActivationCode>> {
    return this.http.post<ApiResponse<DeviceActivationCode>>(
      `${REGISTER_DEVICE_URL}/${deviceId}/activation-code`, {}
    );
  }

  /**
   * Remove an authorized customer from a device.
   * Primary owner cannot be removed.
   * Accessible by: HYKON_ADMIN, DISTRIBUTOR_ADMIN (verified session)
   * DELETE /api/v1/management/devices/{deviceId}/customers/{customerUserId}
   */
  removeDeviceCustomer(
    deviceId: number | string,
    customerUserId: number | string
  ): Observable<ApiResponse<DeviceResponse>> {
    return this.http.delete<ApiResponse<DeviceResponse>>(
      `${REGISTER_DEVICE_URL}/${deviceId}/customers/${customerUserId}`
    );
  }
}

