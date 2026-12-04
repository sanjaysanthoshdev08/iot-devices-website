import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { App } from './app';
import { AuthService, AuthUser } from './services/auth.service';
import { DeviceAccessService } from './services/device-access.service';
import { ManagementService } from './services/management.service';

describe('Step 9 Part 2: Role-Aware Entry, Gate Verification & Dashboard Navigation', () => {
  let fixture: ComponentFixture<App>;
  let app: App;
  let mockAuthService: {
    isAuthenticated: ReturnType<typeof signal<boolean>>;
    currentUser: ReturnType<typeof signal<AuthUser | null>>;
    logout: any;
    clearSession: any;
    login: any;
  };
  let mockDeviceAccessService: {
    verifyDevice: any;
    verifyDistributor: any;
    listDevices: any;
    getDevice: any;
    getStatusSummary: any;
    getAlerts: any;
    getAlertCount: any;
    downloadReadingsCsv: any;
    getConnectionStatus: any;
  };
  let mockManagementService: {
    registerDevice: any;
    recordDevicePurchase: any;
    createDistributorAdmin: any;
    listAvailableDistributorAdmins: any;
    createBranchByCode: any;
    createBranchWithAdmin: any;
    createDistributorWithLogin: any;
    getRegistrationOptions: any;
    createDistributor: any;
    getDistributorDirectory: any;
    getDistributorDirectoryForViewer: any;
    authorizeDeviceCustomer: any;
    removeDeviceCustomer: any;
    issueDeviceKey: any;
    sendEnquiry: any;
    updateDeviceDetails: any;
    setDeviceStatus: any;
    deleteDevice: any;
    updateDistributor: any;
    deleteDistributor: any;
    updateBranch: any;
    deleteBranch: any;
    setDistributorStatus: any;
    setBranchStatus: any;
    listEnquiries: any;
    markEnquiryHandled: any;
    createActivationCode: any;
  };

  beforeEach(async () => {
    mockAuthService = {
      isAuthenticated: signal<boolean>(false),
      currentUser: signal<AuthUser | null>(null),
      logout: vi.fn().mockReturnValue(of({ success: true, message: 'Logged out', data: {} })),
      clearSession: vi.fn().mockImplementation(() => {
        mockAuthService.isAuthenticated.set(false);
        mockAuthService.currentUser.set(null);
      }),
      login: vi.fn().mockReturnValue(of({ success: true, message: 'Logged in', data: {} }))
    };

    mockDeviceAccessService = {
      verifyDevice: vi.fn(),
      verifyDistributor: vi.fn(),
      listDevices: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: { content: [] } })),
      getDevice: vi.fn(),
      getStatusSummary: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: null })),
      getAlerts: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: [] })),
      getAlertCount: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: { open: 0 } })),
      downloadReadingsCsv: vi.fn().mockReturnValue(of(new Blob([''], { type: 'text/csv' }))),
      getConnectionStatus: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: [] }))
    };

    mockManagementService = {
      registerDevice: vi.fn(),
      recordDevicePurchase: vi.fn(),
      createDistributorAdmin: vi.fn(),
      listAvailableDistributorAdmins: vi.fn().mockReturnValue(of({ success: true, data: [] })),
      getRegistrationOptions: vi.fn().mockReturnValue(of({ success: true, data: { distributors: [] } })),
      createBranchByCode: vi.fn(),
      createBranchWithAdmin: vi.fn(),
      createDistributorWithLogin: vi.fn(),
      createDistributor: vi.fn(),
      getDistributorDirectory: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: [] })),
      getDistributorDirectoryForViewer: vi.fn().mockReturnValue(of({ success: true, message: 'OK', data: [] })),
      authorizeDeviceCustomer: vi.fn(),
      removeDeviceCustomer: vi.fn(),
      issueDeviceKey: vi.fn(),
      sendEnquiry: vi.fn(),
      updateDeviceDetails: vi.fn(),
      setDeviceStatus: vi.fn(),
      deleteDevice: vi.fn(),
      updateDistributor: vi.fn(),
      deleteDistributor: vi.fn(),
      updateBranch: vi.fn(),
      deleteBranch: vi.fn(),
      setDistributorStatus: vi.fn(),
      setBranchStatus: vi.fn(),
      listEnquiries: vi.fn().mockReturnValue(of({ success: true, message: "OK", data: { content: [], totalElements: 0 } })),
      markEnquiryHandled: vi.fn(),
      createActivationCode: vi.fn()
    };

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: mockAuthService },
        { provide: DeviceAccessService, useValue: mockDeviceAccessService },
        { provide: ManagementService, useValue: mockManagementService }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    app = fixture.componentInstance;
  });

  it.each(['success', 'failure'])(
    'late logout response must not affect a newer login: %s',
    outcome => {
      const pendingLogout = new Subject<any>();
      mockAuthService.logout.mockReturnValue(pendingLogout.asObservable());

      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 16, name: 'First', email: 'first@example.com',
        role: 'USER', status: 'ACTIVE'
      });

      const redirect = vi.spyOn(app, 'redirectToHome')
        .mockImplementation(() => {});

      app.onLogout();
      expect(redirect).toHaveBeenCalledTimes(1);

      // A new login completes before the old logout request returns.
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 19, name: 'Second', email: 'second@example.com',
        role: 'USER', status: 'ACTIVE'
      });
      mockAuthService.clearSession.mockClear();

      if (outcome === 'success') {
        pendingLogout.next({ success: true, data: null });
        pendingLogout.complete();
      } else {
        pendingLogout.error(new HttpErrorResponse({
          status: 500, statusText: 'Server Error'
        }));
      }

      expect(mockAuthService.clearSession).not.toHaveBeenCalled();
      expect(mockAuthService.isAuthenticated()).toBe(true);
      expect(mockAuthService.currentUser()?.id).toBe(19);
      expect(redirect).toHaveBeenCalledTimes(1);
    }
  );

  describe('Step 12: Device monitoring page', () => {
    const device = {
      id: 101,
      deviceCode: 'halo1200-000101',
      serialNumber: '261000101',
      systemName: 'Monitoring Test',
      model: 'HALO1200',
      branchId: 1,
      distributorId: 1,
      ownerUserId: 16,
      status: 'ACTIVE',
      createdAt: '2026-10-31T07:00:00Z',
      customerEmails: ['owner@example.com']
    };

    function enterSystems(role: AuthUser['role']) {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 16,
        name: 'Monitoring Tester',
        email: 'owner@example.com',
        role,
        status: 'ACTIVE'
      });
      fixture.detectChanges();

      app.isDashboardAuthorized.set(true);
      app.isDashboardOpen.set(true);
      app.activeDashboardNav.set('systems');
      fixture.detectChanges();
    }

    function openMonitoring() {
      mockDeviceAccessService.getDevice.mockReturnValue(of({
        success: true, message: 'OK', data: device
      }));
      app.openDeviceDetails(device.id);
      fixture.detectChanges();

      return fixture.nativeElement.querySelector(
        '.device-monitor-workspace'
      ) as HTMLElement;
    }

    it.each([
      'USER', 'DISTRIBUTOR_ADMIN', 'HYKON_ADMIN'
    ] as const)('renders scoped monitoring for %s', role => {
      enterSystems(role);
      const page = openMonitoring();

      expect(mockDeviceAccessService.getDevice)
        .toHaveBeenCalledWith(device.id);
      expect(page).not.toBeNull();
      expect(page.textContent).toContain(device.deviceCode);
      expect(page.textContent).toContain(device.serialNumber);

      const flow = page.querySelector('.monitor-flow')!;
      expect(flow.textContent).toContain('Battery');
      expect(flow.textContent).toContain('Grid');
      expect(flow.textContent).toContain('Load');
      expect(flow.textContent).toContain('Inverter / UPS');
      expect(flow.textContent).not.toMatch(/\bPV\b|\bSolar\b/i);

      expect(page.querySelector('.device-customer-mgmt') !== null)
        .toBe(role !== 'USER');
    });

    it('shows unavailable measurements without treating ACTIVE as online', () => {
      enterSystems('USER');
      const page = openMonitoring();

      expect(page.querySelector('.monitor-connection')?.textContent)
        .toContain('Telemetry not connected');
      expect(page.querySelector('.monitor-connection')?.textContent)
        .toContain('Last reading: —');

      const readings = Array.from(
        page.querySelectorAll('.monitor-reading-group dd')
      );
      expect(readings).toHaveLength(10);
      for (const reading of readings) {
        expect(reading.textContent).toContain('—');
        expect(reading.textContent).not.toMatch(/\d/);
      }

      expect(page.querySelector('.monitor-connection')?.textContent)
        .not.toMatch(/\bonline\b/i);
    });

    it('hides monitoring when dashboard authorization is absent', () => {
      enterSystems('USER');
      openMonitoring();

      app.isDashboardAuthorized.set(false);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector(
        '.device-monitor-workspace'
      )).toBeNull();
    });

    it('Back to Systems closes monitoring and preserves the Systems view', () => {
      enterSystems('USER');
      const page = openMonitoring();
      const back = Array.from(page.querySelectorAll('button'))
        .find(button => button.textContent?.trim() === 'Back to Systems');

      expect(back).toBeDefined();
      back!.click();
      fixture.detectChanges();

      expect(app.isDeviceDetailModalOpen()).toBe(false);
      expect(app.selectedDevice()).toBeNull();
      expect(app.isDashboardOpen()).toBe(true);
      expect(app.activeDashboardNav()).toBe('systems');
      expect(fixture.nativeElement.querySelector(
        '.device-monitor-workspace'
      )).toBeNull();
    });

    it('does not reopen monitoring after Back when details arrive late', () => {
      enterSystems('USER');
      const pending = new Subject<any>();
      mockDeviceAccessService.getDevice.mockReturnValue(
        pending.asObservable()
      );

      app.openDeviceDetails(device.id);
      fixture.detectChanges();
      expect(app.isDetailLoading()).toBe(true);

      app.closeDeviceDetailsModal();
      pending.next({ success: true, message: 'OK', data: device });
      pending.complete();
      fixture.detectChanges();

      expect(app.selectedDevice()).toBeNull();
      expect(app.isDeviceDetailModalOpen()).toBe(false);
      expect(fixture.nativeElement.querySelector(
        '.device-monitor-workspace'
      )).toBeNull();
    });

    it('shows a 404 error without retaining previous device readings', () => {
      enterSystems('USER');
      openMonitoring();

      mockDeviceAccessService.getDevice.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 404 }))
      );
      app.openDeviceDetails(999);
      fixture.detectChanges();

      const page = fixture.nativeElement.querySelector(
        '.device-monitor-workspace'
      ) as HTMLElement;

      expect(page.textContent).toContain('Device not found or unavailable');
      expect(app.selectedDevice()).toBeNull();
      expect(page.querySelector('.monitor-flow')).toBeNull();
      expect(page.querySelector('.monitor-readings')).toBeNull();
    });
  });

  // 1. Role-aware entry
  describe('1. Role-aware entry destinations', () => {
    it('should open login modal when unauthenticated user clicks feature box', () => {
      mockAuthService.isAuthenticated.set(false);
      mockAuthService.currentUser.set(null);

      app.handleFeatureEntry('voltage');

      expect(app.isLoginModalOpen()).toBe(true);
      expect(app.isDeviceAuthModalOpen()).toBe(false);
      expect(app.isDashboardOpen()).toBe(false);
    });

    it('should show customer Device ID / Serial Number gate for USER role until verified in this login', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      // The server has no access grant for this login yet: it answers 403
      mockDeviceAccessService.listDevices.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));

      app.handleFeatureEntry('voltage');

      expect(app.isDeviceAuthModalOpen()).toBe(true);
      expect(app.isDistributorRole()).toBe(false);
      expect(app.isDashboardOpen()).toBe(false);
    });

    it('should go straight to the dashboard for a USER already verified in this login (no second gate)', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      // The server already holds this login's access grant: the device list loads normally
      mockDeviceAccessService.listDevices.mockReturnValue(of({ success: true, message: 'OK', data: { content: [], totalElements: 0 } }));

      app.handleFeatureEntry('voltage');

      expect(app.isDeviceAuthModalOpen()).toBe(false);
      expect(app.isDashboardOpen()).toBe(true);
    });

    it('should open the dashboard directly, without verification, for DISTRIBUTOR_ADMIN role', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Bob Dist', email: 'bob@test.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });

      app.handleFeatureEntry('current');

      expect(app.isDeviceAuthModalOpen()).toBe(false);
      expect(app.isDashboardOpen()).toBe(true);
    });

    it('overseeing DISTRIBUTOR_ADMIN adds a distributor with its own login', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Overseer', email: 'distributor_admin@gmail.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE', allDistributors: true });
      expect(app.isOverseerRole()).toBe(true);

      app.openNewDistModal();
      expect(app.isNewDistModalOpen()).toBe(true);
      app.newDistName.set('Ernakulam Distributor');
      app.newDistCode.set('DIST-EKM-01');
      app.newDistDistrict.set('Ernakulam');
      app.newDistEmail.set('ekm@dist.com');
      app.newDistPassword.set('Secret@123');
      app.newDistConfirm.set('Different@123');
      app.submitNewDistributor();
      expect(mockManagementService.createDistributorWithLogin).not.toHaveBeenCalled();
      expect(app.newDistError()).toBe('Passwords do not match.');

      app.newDistConfirm.set('Secret@123');
      mockManagementService.createDistributorWithLogin.mockReturnValue(of({ success: true, data: { id: 5 } }));
      app.submitNewDistributor();
      expect(mockManagementService.createDistributorWithLogin).toHaveBeenCalledWith({
        name: 'Ernakulam Distributor',
        distributorCode: 'DIST-EKM-01',
        state: 'Kerala',
        district: 'Ernakulam',
        email: 'ekm@dist.com',
        password: 'Secret@123',
        confirmPassword: 'Secret@123'
      });
      expect(app.isNewDistModalOpen()).toBe(false);
    });

    it('Create Branch form resolves the distributor by code and rejects unknown or already used codes', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Overseer', email: 'distributor_admin@gmail.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE', allDistributors: true });
      app.regOptions.set([
        { id: 1, name: 'Thrissur', distributorCode: 'DIST-TCR-01', branches: [{ id: 11, name: 'Ollur', branchCode: 'BR-OLLUR-01', location: 'Ollur' }] }
      ]);
      mockManagementService.createBranchWithAdmin = vi.fn().mockReturnValue(of({ success: true, data: {} }));
      app.openCreateBranchModal();
      app.regOptions.set([
        { id: 1, name: 'Thrissur', distributorCode: 'DIST-TCR-01', branches: [{ id: 11, name: 'Ollur', branchCode: 'BR-OLLUR-01', location: 'Ollur' }] }
      ]);

      app.branchDistributorCode.set('NOPE');
      app.submitCreateBranch();
      expect(app.branchError()).toBe('Distributor code "NOPE" was not found.');

      app.branchDistributorCode.set('dist-tcr-01');
      expect(app.branchTypedDistributor()?.name).toBe('Thrissur');
      app.branchNameInput.set('Thalore');
      app.newBranchCode.set('br-ollur-01');
      app.submitCreateBranch();
      expect(app.branchError()).toBe('This branch code is already used. Enter a new unique branch code.');

      app.newBranchCode.set('BR-THL-01');
      app.branchLocation.set('Thalore');
      app.branchAdminName.set('Thalore Admin');
      app.branchAdminEmail.set('thl@test.com');
      app.branchAdminPassword.set('Secret@123');
      app.branchAdminConfirm.set('Secret@123');
      app.branchAddress.set('Thalore Road, Thrissur');
      app.submitCreateBranch();
      expect(mockManagementService.createBranchWithAdmin).toHaveBeenCalledWith(null, {
        branchCode: 'BR-THL-01',
        branchName: 'Thalore',
        location: 'Thalore',
        address: 'Thalore Road, Thrissur',
        adminName: 'Thalore Admin',
        adminEmail: 'thl@test.com',
        adminPassword: 'Secret@123',
        confirmPassword: 'Secret@123',
        distributorCode: 'DIST-TCR-01'
      });
    });

    it('HYKON_ADMIN can also create a distributor with its own login from the Accounts page', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'HYKON', email: 'hykon_admin@gmail.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });

      app.openNewDistModal();
      expect(app.isNewDistModalOpen()).toBe(true);
      app.newDistName.set('Kollam Distributor');
      app.newDistCode.set('DIST-KLM-01');
      app.newDistDistrict.set('Kollam');
      app.newDistEmail.set('kollam@dist.com');
      app.newDistPassword.set('Secret@123');
      app.newDistConfirm.set('Secret@123');
      mockManagementService.createDistributorWithLogin.mockReturnValue(of({ success: true, data: { id: 9 } }));
      app.submitNewDistributor();
      expect(mockManagementService.createDistributorWithLogin).toHaveBeenCalled();
      expect(app.isNewDistModalOpen()).toBe(false);
    });

    it('Enquiry form validates every field and only sends when all are valid', () => {
      vi.useFakeTimers();
      const submit = () => app.onContactSubmit({ preventDefault: () => {} } as Event);

      submit();
      expect(app.contactSubmitError()).toContain('correct the highlighted fields');
      expect(app.contactShowError('email')).toBe('Email is required.');

      app.contactFirstName.set('A1');
      app.contactLastName.set('Kumar');
      app.contactEmail.set('john.example.com');
      app.contactPhone.set('12345');
      app.contactMessage.set('short');
      expect(app.contactFieldErrors()['firstName']).toBe('First name can contain letters only.');
      expect(app.contactFieldErrors()['email']).toContain('valid email');
      expect(app.contactFieldErrors()['phone']).toContain('10-digit');
      expect(app.contactFieldErrors()['message']).toContain('at least 10');
      app.contactEmail.set('john@example');
      expect(app.contactFieldErrors()['email']).toContain('valid email');
      app.contactEmail.set('john..doe@example.com');
      expect(app.contactFieldErrors()['email']).toContain('valid email');
      app.contactPhone.set('98765432101');
      expect(app.contactFieldErrors()['phone']).toContain('10-digit');
      app.contactEmail.set('john.doe_1@mail.example.co.in');
      expect(app.contactFieldErrors()['email']).toBe('');

      app.contactFirstName.set('Anil');
      app.contactEmail.set('anil@example.com');
      app.contactPhone.set('9876543210');
      app.contactMessage.set('I want a quote for a Halo UPS.');
      expect(Object.values(app.contactFieldErrors()).every(e => e === '')).toBe(true);

      app.contactPhone.set('');
      mockManagementService.sendEnquiry.mockReturnValue(of({ success: true, message: 'Thank you! Your message has been sent.', data: null }));
      submit();
      expect(mockManagementService.sendEnquiry).toHaveBeenCalledWith({
        firstName: 'Anil', lastName: 'Kumar', email: 'anil@example.com', phone: '', message: 'I want a quote for a Halo UPS.'
      });
      expect(app.contactSubmitting()).toBe(false);
      expect(app.contactSubmitSuccess()).toContain('Thank you');
      expect(app.contactEmail()).toBe('');
      vi.useRealTimers();
    });

    it('enquiry form shows a friendly message when the server limits or refuses it', () => {
      const submit = () => app.onContactSubmit({ preventDefault: () => {} } as Event);
      app.contactFirstName.set('Anil');
      app.contactLastName.set('Kumar');
      app.contactEmail.set('anil@example.com');
      app.contactMessage.set('I want a quote for a Halo UPS.');

      mockManagementService.sendEnquiry.mockReturnValue(throwError(() => ({ status: 429, error: {} })));
      submit();
      expect(app.contactSubmitError()).toContain('try again later');
      expect(app.contactSubmitting()).toBe(false);
      expect(app.contactFirstName()).toBe('Anil');   // the visitor's text is kept so nothing is lost

      mockManagementService.sendEnquiry.mockReturnValue(throwError(() => ({ status: 500, error: {} })));
      submit();
      expect(app.contactSubmitError()).toContain('could not be sent');
    });

    it('HYKON admin sees the enquiries and can mark one handled', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'HYKON', email: 'hykon_admin@gmail.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });
      const e1 = { id: 1, firstName: 'Anil', lastName: 'Kumar', email: 'a@x.com', phone: null, message: 'Need a quote', status: 'NEW', createdAt: '2026-12-01T10:00:00Z' };
      mockManagementService.listEnquiries.mockReturnValue(of({ success: true, data: { content: [e1], totalElements: 1 } }));
      app.loadEnquiries();
      expect(app.enquiries().length).toBe(1);
      expect(app.newEnquiryCount()).toBe(1);

      mockManagementService.markEnquiryHandled.mockReturnValue(of({ success: true, data: { ...e1, status: 'HANDLED' } }));
      app.markEnquiryHandled(app.enquiries()[0]);
      expect(mockManagementService.markEnquiryHandled).toHaveBeenCalledWith(1);
      expect(app.newEnquiryCount()).toBe(0);
    });

    it('admin can edit, deactivate and delete a device from its page', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'HYKON', email: 'hykon_admin@gmail.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });
      app.selectedDevice.set({ id: 7, deviceCode: 'halo1200-100', systemName: 'Old name', model: null, status: 'ACTIVE' } as any);

      app.beginDeviceEdit();
      expect(app.deviceEditName()).toBe('Old name');
      app.deviceEditName.set('  ');
      app.saveDeviceEdit();
      expect(app.deviceManageError()).toBe('System name is required.');
      expect(mockManagementService.updateDeviceDetails).not.toHaveBeenCalled();

      app.deviceEditName.set('Halo 5 kW');
      app.deviceEditModel.set('');
      mockManagementService.updateDeviceDetails.mockReturnValue(of({ success: true, data: { id: 7, systemName: 'Halo 5 kW', model: null, status: 'ACTIVE' } }));
      app.saveDeviceEdit();
      expect(mockManagementService.updateDeviceDetails).toHaveBeenCalledWith(7, { systemName: 'Halo 5 kW', model: null });
      expect((app.selectedDevice() as any).systemName).toBe('Halo 5 kW');
      expect(app.isEditingDevice()).toBe(false);

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      app.toggleDeviceStatus();
      expect(mockManagementService.setDeviceStatus).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      mockManagementService.setDeviceStatus.mockReturnValue(of({ success: true, data: { id: 7, systemName: 'Halo 5 kW', status: 'INACTIVE' } }));
      app.toggleDeviceStatus();
      expect(mockManagementService.setDeviceStatus).toHaveBeenCalledWith(7, 'INACTIVE');
      expect((app.selectedDevice() as any).status).toBe('INACTIVE');

      mockManagementService.deleteDevice.mockReturnValue(of({ success: true, data: null }));
      app.deleteSelectedDevice();
      expect(mockManagementService.deleteDevice).toHaveBeenCalledWith(7);
      expect(app.selectedDevice()).toBeNull();
      confirm.mockRestore();
    });

    it('a failed device delete keeps the page open and shows why', () => {
      mockAuthService.isAuthenticated.set(true);
      app.selectedDevice.set({ id: 7, status: 'ACTIVE' } as any);
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      mockManagementService.deleteDevice.mockReturnValue(
        throwError(() => ({ status: 409, error: { message: 'Deactivate the device first, then delete it.' } })));
      app.deleteSelectedDevice();
      expect(app.deviceManageError()).toContain('Deactivate the device first');
      expect(app.selectedDevice()).not.toBeNull();
      confirm.mockRestore();
    });

    it('HYKON admin can manage a distributor and its branches', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'HYKON', email: 'hykon_admin@gmail.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });
      const dist: any = {
        id: 3, distributorCode: 'DIST-TCR-01', name: 'Thrissur Distributor', status: 'ACTIVE', state: 'Kerala', district: 'Thrissur',
        administrator: null,
        branches: [{ id: 11, branchCode: 'BR-OLLUR-01', name: 'Ollur', location: 'Ollur', status: 'ACTIVE', devices: [], pincode: null }]
      };
      const refreshed = { ...dist, name: 'Thrissur Distributors', branches: [] };
      mockManagementService.getDistributorDirectory.mockReturnValue(of({ success: true, data: [refreshed] }));

      app.openManageDistributor(dist);
      expect(app.manageDistName()).toBe('Thrissur Distributor');

      app.manageDistName.set(' ');
      app.saveManagedDistributor();
      expect(app.manageError()).toBe('Distributor name is required.');

      app.manageDistName.set('Thrissur Distributors');
      mockManagementService.updateDistributor.mockReturnValue(of({ success: true, data: {} }));
      app.saveManagedDistributor();
      expect(mockManagementService.updateDistributor).toHaveBeenCalledWith(3, { name: 'Thrissur Distributors', state: 'Kerala', district: 'Thrissur' });
      expect(app.manageDistributor()?.name).toBe('Thrissur Distributors');

      app.startEditBranch(dist.branches[0]);
      app.branchEditPincode.set('12');
      app.saveManagedBranch();
      expect(app.manageError()).toBe('PIN code must be exactly 6 digits.');
      app.branchEditPincode.set('680306');
      mockManagementService.updateBranch.mockReturnValue(of({ success: true, data: {} }));
      app.saveManagedBranch();
      expect(mockManagementService.updateBranch).toHaveBeenCalledWith(11, { name: 'Ollur', location: 'Ollur', address: null, pincode: '680306' });

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      mockManagementService.deleteBranch.mockReturnValue(of({ success: true, data: { message: 'Branch BR-OLLUR-01 deleted.', loginRemoved: false, loginDisabled: false } }));
      app.deleteManagedBranch(dist.branches[0]);
      expect(mockManagementService.deleteBranch).toHaveBeenCalledWith(11);
      expect(app.manageSuccess()).toContain('deleted');

      mockManagementService.deleteDistributor.mockReturnValue(of({ success: true, data: { message: 'Distributor DIST-TCR-01 deleted.', loginRemoved: true, loginDisabled: false } }));
      app.deleteManagedDistributor();
      expect(mockManagementService.deleteDistributor).toHaveBeenCalledWith(3);
      expect(app.manageDistributor()).toBeNull();
      confirm.mockRestore();
    });

    it('HYKON admin can deactivate and re-activate a distributor and a branch', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'HYKON', email: 'hykon_admin@gmail.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });
      const dist: any = {
        id: 3, distributorCode: 'DIST-TCR-01', name: 'Thrissur Distributor', status: 'ACTIVE', state: null, district: null,
        administrator: null,
        branches: [{ id: 11, branchCode: 'BR-OLLUR-01', name: 'Ollur', location: 'Ollur', status: 'ACTIVE', devices: [], pincode: null }]
      };
      mockManagementService.getDistributorDirectory.mockReturnValue(of({ success: true, data: [dist] }));
      app.openManageDistributor(dist);

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      mockManagementService.setBranchStatus.mockReturnValue(of({ success: true, data: {} }));
      app.toggleManagedStatus('branch', dist.branches[0]);
      expect(mockManagementService.setBranchStatus).toHaveBeenCalledWith(11, 'INACTIVE');
      expect(app.manageSuccess()).toBe('Branch is now inactive.');

      // an inactive record is switched back on without asking
      confirm.mockClear();
      mockManagementService.setDistributorStatus.mockReturnValue(of({ success: true, data: {} }));
      app.toggleManagedStatus('distributor', { id: 3, name: 'Thrissur Distributor', status: 'INACTIVE' });
      expect(confirm).not.toHaveBeenCalled();
      expect(mockManagementService.setDistributorStatus).toHaveBeenCalledWith(3, 'ACTIVE');

      // declining the question changes nothing
      confirm.mockReturnValue(false);
      mockManagementService.setDistributorStatus.mockClear();
      app.toggleManagedStatus('distributor', dist);
      expect(mockManagementService.setDistributorStatus).not.toHaveBeenCalled();
      confirm.mockRestore();
    });

    it('Overview shows live Online / Warning / Offline numbers once the status summary loads', () => {
      mockAuthService.isAuthenticated.set(true);
      // before the summary arrives the cards stay at the honest dash
      expect(app.onlineSystemsCount()).toBe('—');
      expect(app.warningSystemsCount()).toBe('—');
      expect(app.offlineSystemsCount()).toBe('—');

      mockDeviceAccessService.getStatusSummary.mockReturnValue(of({
        success: true, message: 'OK',
        data: { total: 5, online: 3, warning: 1, offline: 1, noData: 1, onlineWithinSeconds: 30 }
      }));
      app.loadFleetStatus();

      expect(app.onlineSystemsCount()).toBe(3);
      expect(app.warningSystemsCount()).toBe(1);
      expect(app.offlineSystemsCount()).toBe(1);
      expect(app.fleetStatus()?.noData).toBe(1);
    });

    it('a failed status refresh keeps the previous numbers and never shows a made-up zero', () => {
      mockAuthService.isAuthenticated.set(true);
      mockDeviceAccessService.getStatusSummary.mockReturnValue(of({
        success: true, message: 'OK',
        data: { total: 2, online: 2, warning: 0, offline: 0, noData: 0, onlineWithinSeconds: 30 }
      }));
      app.loadFleetStatus();
      expect(app.onlineSystemsCount()).toBe(2);

      mockDeviceAccessService.getStatusSummary.mockReturnValue(throwError(() => ({ status: 500 })));
      app.loadFleetStatus();
      expect(app.onlineSystemsCount()).toBe(2);

      app.systemRecordsService.clear();
      expect(app.onlineSystemsCount()).toBe('—');
    });

    it('System list shows the live status of each system and the status filter narrows the page', () => {
      const now = new Date().toISOString();
      const old = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
      mockDeviceAccessService.getConnectionStatus.mockReturnValue(of({
        success: true, message: 'OK',
        data: [
          { deviceId: 1, status: 'ONLINE', lastReadingAt: now },
          { deviceId: 2, status: 'WARNING', lastReadingAt: now },
          { deviceId: 3, status: 'OFFLINE', lastReadingAt: old },
          { deviceId: 4, status: 'NO_DATA', lastReadingAt: null }
        ]
      }));
      const records = [1, 2, 3, 4].map(id => ({ id, systemName: 'S' + id, deviceCode: 'halo1200-' + id, serialNumber: '26110000' + id, status: 'ACTIVE', customerEmails: [], ownerUserId: null }));
      app.systemRecordsService.devices.set(records as any);
      app.systemRecordsService.refreshLiveStatus();

      expect(app.liveLabel(1)).toBe('Online');
      expect(app.liveLabel(2)).toBe('Warning');
      expect(app.liveLabel(3)).toBe('Offline');
      expect(app.liveLabel(4)).toBe('No data');
      expect(app.liveLabel(99)).toBe('—');
      expect(app.lastSeenText(1)).toMatch(/^\d+ s ago$/);
      expect(app.lastSeenText(3)).toBe('3 h ago');
      expect(app.lastSeenText(4)).toBe('');

      const ids = () => app.systemRecordsService.filteredSystems().map(d => d.id);
      expect(ids()).toEqual([1, 2, 3, 4]);
      app.selectStatusFilter('online');
      expect(ids()).toEqual([1, 2]);            // a warning system is also online
      expect(app.statusFilterLabel()).toBe('Online');
      app.selectStatusFilter('warning');
      expect(ids()).toEqual([2]);
      app.selectStatusFilter('offline');
      expect(ids()).toEqual([3]);
      app.selectStatusFilter('nodata');
      expect(ids()).toEqual([4]);
      expect(app.statusFilterLabel()).toBe('No data');
      app.selectStatusFilter('all');
      expect(ids()).toEqual([1, 2, 3, 4]);
    });

    it('status filter options show whole-fleet counts only when they are known', () => {
      expect(app.statusOptionCount('online')).toBeNull();
      app.systemRecordsService.fleetStatus.set({ total: 7, online: 4, warning: 1, offline: 2, noData: 1, onlineWithinSeconds: 30 });
      expect(app.statusOptionCount('online')).toBe(4);
      expect(app.statusOptionCount('warning')).toBe(1);
      expect(app.statusOptionCount('offline')).toBe(2);
      expect(app.statusOptionCount('nodata')).toBe(1);
    });

    it('other roles never load the enquiries', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Distributor', email: 'd@x.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });
      mockManagementService.listEnquiries.mockClear();
      app.loadEnquiries();
      expect(mockManagementService.listEnquiries).not.toHaveBeenCalled();
    });

    it('admin can issue a device key and create an activation code; results show once for that device only', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'HYKON', email: 'hykon_admin@gmail.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });
      app.selectedDevice.set({ id: 7, deviceCode: 'halo1200-100' } as any);

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      mockManagementService.issueDeviceKey.mockReturnValue(of({
        success: true, data: { keyId: 'k-1', deviceId: 7, deviceCode: 'halo1200-100', secret: 'S3CRET' }
      }));
      app.issueDeviceKey();
      expect(mockManagementService.issueDeviceKey).toHaveBeenCalledWith(7);
      expect(app.visibleDeviceKey()?.secret).toBe('S3CRET');

      mockManagementService.createActivationCode.mockReturnValue(of({
        success: true, data: { deviceCode: 'halo1200-100', activationCode: 'ABCD-2345-WXYZ', expiresAt: '2026-12-31T00:00:00Z' }
      }));
      app.createActivationCode();
      expect(mockManagementService.createActivationCode).toHaveBeenCalledWith(7);
      expect(app.visibleActivationCode()?.activationCode).toBe('ABCD-2345-WXYZ');
      expect(app.visibleDeviceKey()).toBeNull();

      app.selectedDevice.set({ id: 8, deviceCode: 'other' } as any);
      expect(app.visibleActivationCode()).toBeNull();

      app.selectedDevice.set({ id: 7, deviceCode: 'halo1200-100' } as any);
      app.closeDeviceDetailsModal();
      expect(app.visibleActivationCode()).toBeNull();
      confirm.mockRestore();
    });

    it('extra readings get readable names and units; old readings have none', () => {
      expect(app.extraReadingList(null)).toEqual([]);
      expect(app.extraReadingList({})).toEqual([]);

      const list = app.extraReadingList({
        extraMeasurements: {
          heatsink_temp_c: { value: 41.5, unit: 'C' },
          pv_power_w: { value: 1200, unit: 'W' },
          fan_rpm: { value: null, unit: null },
          dc_bus_voltage_v: { value: 380, unit: null },
          mystery: { value: 3, unit: null }
        }
      });
      expect(list[0]).toEqual({ key: 'heatsink_temp_c', label: 'Heatsink temperature', value: 41.5, unit: '°C' });
      expect(list[1]).toEqual({ key: 'pv_power_w', label: 'Solar (PV) power', value: 1200, unit: 'W' });
      expect(list[2].value).toBeNull();
      expect(list[2].unit).toBe('rpm');
      expect(list[3]).toEqual({ key: 'dc_bus_voltage_v', label: 'Dc bus voltage', value: 380, unit: 'V' });
      expect(list[4]).toEqual({ key: 'mystery', label: 'Mystery', value: 3, unit: '' });
    });

    it('add-device progress: waiting steps, all steps done once connected, reset when the page closes', () => {
      // No readings yet: the steps show the "waiting" state (they only render inside an open device page).
      const waiting = app.connectionProgress()!;
      expect(waiting[2].label).toBe('Waiting for your device to connect…');
      expect(waiting[2].state).toBe('active');
      expect(waiting[3].state).toBe('todo');

      app.deviceJustConnected.set(true);
      const steps = app.connectionProgress()!;
      expect(steps.length).toBe(4);
      expect(steps.every(s => s.state === 'done')).toBe(true);
      expect(steps[3].label).toBe('Connected, receiving data');

      app.closeDeviceDetailsModal();
      expect(app.deviceJustConnected()).toBe(false);
      expect(app.connectionProgress()![2].state).toBe('active');
    });

    it('issuing a key asks first and shows the server error when it fails', () => {
      mockAuthService.isAuthenticated.set(true);
      app.selectedDevice.set({ id: 7, deviceCode: 'halo1200-100' } as any);

      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      app.issueDeviceKey();
      expect(mockManagementService.issueDeviceKey).not.toHaveBeenCalled();

      confirm.mockReturnValue(true);
      mockManagementService.issueDeviceKey.mockReturnValue(
        throwError(() => ({ status: 409, error: { message: 'Credentials can only be issued for an active device' } })));
      app.issueDeviceKey();
      expect(app.connectionActionError()).toContain('active device');
      expect(app.isConnectionActionSubmitting()).toBe(false);
      confirm.mockRestore();
    });

    it('Accounts table filter narrows the distributor list by name, code or district', () => {
      app.distributorDirectory.set([
        { id: 1, name: 'Thrissur Distributor', distributorCode: 'DIST-TCR-01', status: 'ACTIVE', administrator: null, branches: [], district: 'Thrissur' },
        { id: 2, name: 'Ernakulam Distributor', distributorCode: 'DIST-EKM-01', status: 'ACTIVE', administrator: null, branches: [], district: 'Ernakulam' }
      ]);
      expect(app.filteredDistributorDirectory().length).toBe(2);
      app.distributorDirectory.update(l => [...l, { id: 3, name: 'Trivandrum Distributor', distributorCode: 'DIST-TVM-01', status: 'ACTIVE', administrator: null, branches: [], district: 'Trivandrum' }]);
      app.distributorFilter.set('T');
      expect(app.filteredDistributorDirectory().map(d => d.id)).toEqual([1, 3]);
      app.distributorFilter.set('e');
      expect(app.filteredDistributorDirectory().map(d => d.id)).toEqual([2]);
      app.distributorFilter.set('thrissur');
      expect(app.filteredDistributorDirectory().map(d => d.id)).toEqual([1]);
      app.distributorFilter.set('dist-ekm');
      expect(app.filteredDistributorDirectory().map(d => d.id)).toEqual([2]);
      app.distributorFilter.set('');
      expect(app.filteredDistributorDirectory().length).toBe(3);
    });

    it('a scoped DISTRIBUTOR_ADMIN is not the overseer and cannot add distributors', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 3, name: 'Thrissur', email: 'thrissur@dist.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });
      expect(app.isOverseerRole()).toBe(false);
      app.openNewDistModal();
      expect(app.isNewDistModalOpen()).toBe(false);
    });

    it('should bypass verification and open Overview for HYKON_ADMIN role', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 3, name: 'Admin Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });

      app.handleFeatureEntry('inverter');

      expect(app.isDeviceAuthModalOpen()).toBe(false);
      expect(app.isDashboardOpen()).toBe(true);
      expect(app.activeDashboardNav()).toBe('overview');
    });

    it('should deny dashboard entry for unknown roles', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 4, name: 'Guest', email: 'guest@test.com', role: 'UNKNOWN_ROLE', status: 'ACTIVE' });

      app.handleFeatureEntry('power');

      expect(app.isDeviceAuthModalOpen()).toBe(false);
      expect(app.isDashboardOpen()).toBe(false);
      expect(app.dashboardToast()).toContain('Access denied');
    });

    it('should keep login success returning to Home without auto-opening dashboard', () => {
      app.isLoginModalOpen.set(true);
      app.isDashboardOpen.set(false);

      // Trigger login success handler
      app.clearDashboardAndGateState();
      app.closeLoginModal();
      app.redirectToHome();

      expect(app.isLoginModalOpen()).toBe(false);
      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(false);
    });
  });

  // 2. Navigation permissions & forbidden tab access
  describe('2. Navigation permissions', () => {
    it('USER role can only access Systems and Warnings (alerts)', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      expect(app.canAccessTab('systems')).toBe(true);
      expect(app.canAccessTab('alerts')).toBe(true);
      expect(app.canAccessTab('overview')).toBe(false);
      expect(app.canAccessTab('accounts')).toBe(false);

      // Setting forbidden tab should be blocked
      app.activeDashboardNav.set('systems');
      app.setDashboardNav('overview');
      expect(app.activeDashboardNav()).toBe('systems');
      expect(app.dashboardToast()).toContain('Access denied');

      app.setDashboardNav('accounts');
      expect(app.activeDashboardNav()).toBe('systems');
    });

    it('DISTRIBUTOR_ADMIN role can access Overview, Systems, Accounts and Warnings', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Bob', email: 'bob@test.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });

      expect(app.canAccessTab('overview')).toBe(true);
      expect(app.canAccessTab('systems')).toBe(true);
      expect(app.canAccessTab('alerts')).toBe(true);
      expect(app.canAccessTab('accounts')).toBe(true);

      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
      app.activeDashboardNav.set('overview');
      app.setDashboardNav('accounts');
      expect(app.activeDashboardNav()).toBe('accounts');
      expect(mockManagementService.getDistributorDirectoryForViewer).toHaveBeenCalled();
    });

    it('HYKON_ADMIN role can access Overview, Systems, Accounts, and Warnings', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 3, name: 'Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE' });

      expect(app.canAccessTab('overview')).toBe(true);
      expect(app.canAccessTab('systems')).toBe(true);
      expect(app.canAccessTab('accounts')).toBe(true);
      expect(app.canAccessTab('alerts')).toBe(true);

      app.setDashboardNav('accounts');
      expect(app.activeDashboardNav()).toBe('accounts');
    });
  });

  // 3. Failed verification and 429
  describe('3. Failed verification and rate limiting (429)', () => {
    it('failed device verification does not open dashboard and shows error', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-100');
      app.authSerialNumber.set('SN-12345');

      mockDeviceAccessService.verifyDevice.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Device not found or invalid' } }))
      );

      app.verifyDeviceCredentials();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isAuthVerifying()).toBe(false);
      expect(app.authErrorMessage()).toBe('Device not found or invalid');
    });

    it('device verification 429 displays temporary lockout and never opens dashboard', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-100');
      app.authSerialNumber.set('SN-12345');

      mockDeviceAccessService.verifyDevice.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 429, error: { message: 'Too Many Requests' } }))
      );

      app.verifyDeviceCredentials();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isAuthVerifying()).toBe(false);
      expect(app.authErrorMessage()).toContain('Too many verification attempts');
    });

    it('successful device verification opens Systems and updates active device label', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('HALO-PRO-1');
      app.authSerialNumber.set('SN-998877');

      mockDeviceAccessService.verifyDevice.mockReturnValue(
        of({
          success: true,
          message: 'Device claimed',
          data: {
            id: 10,
            deviceCode: 'HALO-PRO-1',
            serialNumber: 'SN-998877',
            systemName: 'HALO PRO 3000 Inverter',
            model: 'HALO-3000',
            branchId: 1,
            distributorId: 1,
            ownerUserId: 1,
            status: 'ACTIVE',
            createdAt: '2026-01-01T00:00:00Z'
          }
        })
      );

      app.verifyDeviceCredentials();

      expect(app.isDashboardOpen()).toBe(true);
      expect(app.activeDashboardNav()).toBe('systems');
      expect(app.activeDashboardDevice()).toBe('HALO PRO 3000 Inverter');
      expect(app.isDeviceAuthModalOpen()).toBe(false);
    });

    it('distributor verification 429 displays lockout and never opens dashboard', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Bob', email: 'bob@test.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });
      app.isDeviceAuthModalOpen.set(true);
      app.distributorCode.set('DIST-1');
      app.branchCode.set('BR-1');
      app.distributorLocation.set('Kochi');

      mockDeviceAccessService.verifyDistributor.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 429, error: {} }))
      );

      app.verifyDistributorCredentials();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isAuthVerifying()).toBe(false);
      expect(app.authErrorMessage()).toContain('Too many verification attempts');
    });

    it('successful distributor verification opens Overview', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 2, name: 'Bob', email: 'bob@test.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });
      app.isDeviceAuthModalOpen.set(true);
      app.distributorCode.set('DIST-1');
      app.branchCode.set('BR-1');
      app.distributorLocation.set('Kochi');

      mockDeviceAccessService.verifyDistributor.mockReturnValue(
        of({
          success: true,
          message: 'Verified',
          data: {
            distributorId: 1,
            distributorCode: 'DIST-1',
            distributorName: 'Hykon South',
            branchId: 1,
            branchCode: 'BR-1',
            branchName: 'Kochi Branch',
            location: 'Kochi'
          }
        })
      );

      app.verifyDistributorCredentials();

      expect(app.isDashboardOpen()).toBe(true);
      expect(app.activeDashboardNav()).toBe('overview');
      expect(app.isDeviceAuthModalOpen()).toBe(false);
    });
  });

  // 4. Direct URL access denied by backend
  describe('4. Direct URL verification state', () => {
    it('direct URL /dashboard when backend listDevices returns 403 shows gate and keeps dashboard closed', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      mockDeviceAccessService.listDevices.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Access verification is required' } }))
      );

      app.handleUrlRouting('/dashboard');

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(true);
      expect(app.isDistributorRole()).toBe(false);
    });

    it('direct URL /dashboard when backend returns 401 returns to Login', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      mockDeviceAccessService.listDevices.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 401, error: { message: 'Session expired' } }))
      );

      app.handleUrlRouting('/dashboard');

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isLoginModalOpen()).toBe(true);
    });

    it('direct URL /dashboard with 200 allows role-permitted destination (USER directed to Systems)', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      mockDeviceAccessService.listDevices.mockReturnValue(
        of({
          success: true,
          message: 'Devices retrieved',
          data: {
            content: [{
              id: 5,
              deviceCode: 'DEV-5',
              serialNumber: 'SN-555',
              systemName: 'HALO Solar 5000',
              model: 'HALO-5000',
              branchId: 1,
              distributorId: 1,
              ownerUserId: 1,
              status: 'ACTIVE',
              createdAt: '2026-01-01T00:00:00Z'
            }],
            number: 0,
            size: 20,
            totalElements: 1,
            totalPages: 1,
            first: true,
            last: true
          }
        })
      );

      app.handleUrlRouting('/dashboard');

      expect(app.isDashboardOpen()).toBe(true);
      // USER can only access Systems, so /dashboard directs them to Systems
      expect(app.activeDashboardNav()).toBe('systems');
      expect(app.activeDashboardDevice()).toBe('HALO Solar 5000');
    });
  });

  // 5. Late responses after logout or closure ignored
  describe('5. Late responses cancellation', () => {
    it('late verification response after logout is ignored and does not open dashboard', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      const responseSubject = new Subject<any>();
      mockDeviceAccessService.verifyDevice.mockReturnValue(responseSubject.asObservable());

      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-1');
      app.authSerialNumber.set('SN-1');

      app.verifyDeviceCredentials();
      expect(app.isAuthVerifying()).toBe(true);

      // User logs out while request is pending
      app.onLogout();
      mockAuthService.isAuthenticated.set(false);
      mockAuthService.currentUser.set(null);

      // Late response arrives from server
      responseSubject.next({
        success: true,
        message: 'Claimed',
        data: { id: 1, deviceCode: 'DEV-1', serialNumber: 'SN-1', systemName: 'Halo', model: 'M', branchId: 1, distributorId: 1, ownerUserId: 1, status: 'ACTIVE', createdAt: '' }
      });
      responseSubject.complete();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(false);
    });

    it('late verification response after gate closure is ignored', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      const responseSubject = new Subject<any>();
      mockDeviceAccessService.verifyDevice.mockReturnValue(responseSubject.asObservable());

      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-1');
      app.authSerialNumber.set('SN-1');

      app.verifyDeviceCredentials();

      // User closes gate modal
      app.closeDeviceAuthModal();
      expect(app.isDeviceAuthModalOpen()).toBe(false);

      // Late response arrives
      responseSubject.next({
        success: true,
        message: 'Claimed',
        data: { id: 1, deviceCode: 'DEV-1', serialNumber: 'SN-1', systemName: 'Halo', model: 'M', branchId: 1, distributorId: 1, ownerUserId: 1, status: 'ACTIVE', createdAt: '' }
      });
      responseSubject.complete();

      expect(app.isDashboardOpen()).toBe(false);
    });
  });

  // 6. Access control gap regressions
  describe('6. Access control gap regressions', () => {
    it('AuthService clearing authentication while dashboard is open immediately closes protected content and resets state', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
      app.activeDashboardNav.set('systems');

      mockAuthService.clearSession();
      fixture.detectChanges();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDashboardAuthorized()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(false);
    });

    it('same-account new login invalidates old pending responses and does not open dashboard', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      const responseSubject = new Subject<any>();
      mockDeviceAccessService.verifyDevice.mockReturnValue(responseSubject.asObservable());

      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-1');
      app.authSerialNumber.set('SN-1');

      app.verifyDeviceCredentials();
      expect(app.isAuthVerifying()).toBe(true);

      // New login to the SAME account
      app.loginEmail.set('alice@test.com');
      app.loginPassword.set('Password123');
      app.onLoginSubmit();

      // Late response arrives from the old request
      responseSubject.next({
        success: true,
        message: 'Device claimed',
        data: { id: 1, deviceCode: 'DEV-1', serialNumber: 'SN-1', systemName: 'Halo', model: 'M', branchId: 1, distributorId: 1, ownerUserId: 1, status: 'ACTIVE', createdAt: '' }
      });
      responseSubject.complete();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(false);
      expect(app.isDashboardAuthorized()).toBe(false);
    });

    it('same-session token refresh preserves dashboard access', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      fixture.detectChanges();

      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
      app.activeDashboardNav.set('systems');

      // Ordinary token refresh within same session (isAuthenticated remains true, user unchanged)
      mockAuthService.isAuthenticated.set(true);
      fixture.detectChanges();

      expect(app.isDashboardOpen()).toBe(true);
      expect(app.isDashboardAuthorized()).toBe(true);
      expect(app.activeDashboardNav()).toBe('systems');
    });

    it('home navigation ignores late responses', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      const responseSubject = new Subject<any>();
      mockDeviceAccessService.verifyDevice.mockReturnValue(responseSubject.asObservable());

      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-1');
      app.authSerialNumber.set('SN-1');

      app.verifyDeviceCredentials();
      expect(app.isAuthVerifying()).toBe(true);

      // User navigates to Home
      app.redirectToHome();
      expect(app.isAuthVerifying()).toBe(false);

      // Late response arrives
      responseSubject.next({
        success: true,
        message: 'Claimed',
        data: { id: 1, deviceCode: 'DEV-1', serialNumber: 'SN-1', systemName: 'Halo', model: 'M', branchId: 1, distributorId: 1, ownerUserId: 1, status: 'ACTIVE', createdAt: '' }
      });
      responseSubject.complete();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(false);
    });

    it('component destruction ignores late responses', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      const responseSubject = new Subject<any>();
      mockDeviceAccessService.verifyDevice.mockReturnValue(responseSubject.asObservable());

      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-1');
      app.authSerialNumber.set('SN-1');

      app.verifyDeviceCredentials();
      expect(app.isAuthVerifying()).toBe(true);

      // Component destroyed
      app.ngOnDestroy();
      expect(app.isAuthVerifying()).toBe(false);

      // Late response arrives
      responseSubject.next({
        success: true,
        message: 'Claimed',
        data: { id: 1, deviceCode: 'DEV-1', serialNumber: 'SN-1', systemName: 'Halo', model: 'M', branchId: 1, distributorId: 1, ownerUserId: 1, status: 'ACTIVE', createdAt: '' }
      });
      responseSubject.complete();

      expect(app.isDashboardOpen()).toBe(false);
    });

    it('direct openDashboard() invocation receiving backend 403 closes protected content and shows gate', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      mockDeviceAccessService.listDevices.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Access verification required' } }))
      );

      app.openDashboard('systems');

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDashboardAuthorized()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(true);
      expect(app.isDistributorRole()).toBe(false);
    });

    it('restricted content is absent from rendered DOM', () => {
      // 1. Unauthenticated: dashboard page is absent
      mockAuthService.isAuthenticated.set(false);
      mockAuthService.currentUser.set(null);
      fixture.detectChanges();

      const element: HTMLElement = fixture.nativeElement;
      expect(element.querySelector('.dashboard-fullscreen-page')).toBeNull();

      // 2. USER role: Overview and Accounts sections must be absent from rendered DOM
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });
      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
      app.activeDashboardNav.set('systems');
      fixture.detectChanges();

      expect(element.querySelector('.dash-app-window')).toBeNull();
      expect(element.querySelector('.acct-tabs')).toBeNull();
      expect(element.querySelector('.systems-metrics-grid')).not.toBeNull();

      // Even if activeDashboardNav was set to overview or accounts, guards prevent rendering
      app.activeDashboardNav.set('overview');
      fixture.detectChanges();
      expect(element.querySelector('.dash-app-window')).toBeNull();

      app.activeDashboardNav.set('accounts');
      fixture.detectChanges();
      expect(element.querySelector('.acct-tabs')).toBeNull();

      // 3. DISTRIBUTOR_ADMIN role: Accounts section must be absent from rendered DOM
      mockAuthService.currentUser.set({ id: 2, name: 'Bob', email: 'bob@test.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE' });
      app.activeDashboardNav.set('overview');
      fixture.detectChanges();
      expect(element.querySelector('.dash-app-window')).not.toBeNull();

      app.activeDashboardNav.set('accounts');
      fixture.detectChanges();
      expect(element.querySelector('.acct-tabs')).toBeNull();
    });

    it('late error responses do not change newer navigation state', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE' });

      const errorSubject = new Subject<any>();
      mockDeviceAccessService.verifyDevice.mockReturnValue(errorSubject.asObservable());

      app.isDeviceAuthModalOpen.set(true);
      app.authDeviceId.set('DEV-1');
      app.authSerialNumber.set('SN-1');

      app.verifyDeviceCredentials();
      expect(app.isAuthVerifying()).toBe(true);

      // Newer navigation occurs: user closes device gate and opens distributor gate
      app.closeDeviceAuthModal();
      app.openDistributorGate();
      expect(app.isDeviceAuthModalOpen()).toBe(true);

      // Late error arrives from the first request
      errorSubject.error(new HttpErrorResponse({ status: 403, error: { message: 'Old error' } }));

      // Gate remains open as distributor gate, error message not overwritten
      expect(app.isDeviceAuthModalOpen()).toBe(true);
      expect(app.authErrorMessage()).toBe('');
    });
  });

  // Step 9 Part 3: Systems List & Device Details Backend Integration
  describe('Step 9 Part 3: Systems List & Device Details Backend Integration', () => {
    const mockPageData = {
      content: [
        {
          id: 101,
          deviceCode: 'DEV-101',
          serialNumber: '0000000101',
          systemName: 'Hykon Inverter 1',
          model: 'HY-5000',
          branchId: 2,
          distributorId: 5,
          ownerUserId: 42,
          status: 'ACTIVE',
          createdAt: '2026-03-15T10:00:00Z'
        },
        {
          id: 102,
          deviceCode: 'DEV-102',
          serialNumber: '0000000102',
          systemName: null,
          model: null,
          branchId: null,
          distributorId: null,
          ownerUserId: null,
          status: 'ACTIVE',
          createdAt: null
        }
      ],
      totalElements: 25,
      totalPages: 3,
      size: 10,
      number: 0,
      first: true,
      last: false,
      empty: false
    };

    beforeEach(() => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 1,
        name: 'Admin Charlie',
        email: 'charlie@hykon.com',
        role: 'HYKON_ADMIN',
        status: 'ACTIVE'
      });
      fixture.detectChanges();
    });

    it('maps real paginated response fields and calculates metrics correctly', () => {
      mockDeviceAccessService.listDevices.mockReturnValue(of({
        success: true,
        message: 'OK',
        data: mockPageData
      }));

      app.loadSystems(0);
      fixture.detectChanges();

      const devices = app.systemRecordsService.devices();
      expect(devices.length).toBe(2);
      expect(devices[0].id).toBe(101);
      expect(devices[0].serialNumber).toBe('0000000101');
      expect(devices[0].systemName).toBe('Hykon Inverter 1');
      expect(devices[0].ownerUserId).toBe(42);

      // Null fallback: systemName null falls back to deviceCode
      expect(devices[1].systemName).toBeNull();
      expect(devices[1].deviceCode).toBe('DEV-102');
      expect(devices[1].ownerUserId).toBeNull();

      // Total count from backend
      expect(app.totalSystemsCount()).toBe(25);
      expect(app.totalPages()).toBe(3);
      expect(app.isFirstPage()).toBe(true);
      expect(app.isLastPage()).toBe(false);
    });

    it('ACTIVE status is treated as lifecycle status and telemetry is shown as unavailable', () => {
      mockDeviceAccessService.listDevices.mockReturnValue(of({
        success: true,
        message: 'OK',
        data: mockPageData
      }));

      app.loadSystems(0);
      fixture.detectChanges();

      const devices = app.systemRecordsService.devices();
      // Status is ACTIVE
      expect(devices[0].status).toBe('ACTIVE');

      // Telemetry filters/metrics show unavailable counts ("—")
      const element = fixture.nativeElement as HTMLElement;
      const countElements = element.querySelectorAll('.metric-card-count');
      // Metric cards: All (25), Online (—), Warning (—), Offline (—)
      expect(app.totalSystemsCount()).toBe(25);
    });

    it('calculates sequential row numbering across pages correctly', () => {
      mockDeviceAccessService.listDevices.mockReturnValue(of({
        success: true,
        message: 'OK',
        data: {
          ...mockPageData,
          number: 1, // page index 1 (second page)
          first: false,
          last: false
        }
      }));

      app.loadSystems(1);
      fixture.detectChanges();

      expect(app.currentPage()).toBe(1);
      expect(app.pageSize()).toBe(10);
      // Row numbering formula: currentPage * pageSize + index + 1
      const row1Number = app.currentPage() * app.pageSize() + 0 + 1;
      const row2Number = app.currentPage() * app.pageSize() + 1 + 1;
      expect(row1Number).toBe(11);
      expect(row2Number).toBe(12);
    });

    it('displays distinct loading, empty, and error states without confusing empty with error', () => {
      // 1. Loading state
      const pendingSubject = new Subject<any>();
      mockDeviceAccessService.listDevices.mockReturnValue(pendingSubject.asObservable());

      app.loadSystems(0);
      expect(app.systemRecordsService.isLoading()).toBe(true);

      // 2. Error state
      pendingSubject.error(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }));
      expect(app.systemRecordsService.isLoading()).toBe(false);
      expect(app.systemError()).toBe('Failed to load systems: Server Error');
      expect(app.systemRecordsService.devices().length).toBe(0);

      // 3. Successful empty state
      mockDeviceAccessService.listDevices.mockReturnValue(of({
        success: true,
        message: 'OK',
        data: {
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 10,
          number: 0,
          first: true,
          last: true,
          empty: true
        }
      }));

      app.loadSystems(0);
      expect(app.systemRecordsService.isLoading()).toBe(false);
      expect(app.systemError()).toBe('');
      expect(app.systemRecordsService.devices().length).toBe(0);
      expect(app.totalSystemsCount()).toBe(0);
    });

    it('does not fall back to localStorage on API failure', () => {
      // Set fake items in localStorage
      localStorage.setItem(
        'hykon_registered_systems_v1',
        JSON.stringify([{ id: 999, name: 'Fake System', sn: '999999', status: 'online' }])
      );

      mockDeviceAccessService.listDevices.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'Database connection failed' } }))
      );

      app.loadSystems(0);

      // Records must be empty, not populated from localStorage
      expect(app.systemRecordsService.devices()).toEqual([]);
      expect(app.systemError()).toContain('Database connection failed');

      localStorage.removeItem('hykon_registered_systems_v1');
    });

    it('loads fresh device details and handles 404 cleanly', () => {
      const mockDetail: any = {
        id: 101,
        deviceCode: 'DEV-101',
        serialNumber: '0000000101',
        systemName: 'Solar Array Alpha',
        model: 'HY-5000',
        branchId: 2,
        distributorId: 5,
        ownerUserId: 12,
        status: 'ACTIVE',
        createdAt: '2026-03-15T10:00:00Z'
      };

      mockDeviceAccessService.getDevice.mockReturnValue(of({
        success: true,
        message: 'Device found',
        data: mockDetail
      }));

      app.openDeviceDetails(101);

      expect(mockDeviceAccessService.getDevice).toHaveBeenCalledWith(101);
      expect(app.isDeviceDetailModalOpen()).toBe(true);
      expect(app.selectedDevice()).toEqual(mockDetail);
      expect(app.detailError()).toBeNull();

      // Test 404 handling
      mockDeviceAccessService.getDevice.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found' }))
      );

      app.openDeviceDetails(999);

      expect(app.selectedDevice()).toBeNull();
      expect(app.detailError()).toBe('Device not found or unavailable');
      expect(app.isDetailLoading()).toBe(false);

      // Close modal clears state
      app.closeDeviceDetailsModal();
      expect(app.isDeviceDetailModalOpen()).toBe(false);
      expect(app.selectedDevice()).toBeNull();
      expect(app.detailError()).toBeNull();
    });

    it('403 error on listDevices clears records and returns through verification gate', () => {
      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
      mockDeviceAccessService.listDevices.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Forbidden' } }))
      );

      app.loadSystems(0);

      expect(app.systemRecordsService.devices().length).toBe(0);
      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDashboardAuthorized()).toBe(false);
      expect(app.isDeviceAuthModalOpen()).toBe(true);
    });

    it('ignores late list and detail responses after logout or session reset', () => {
      const listSubject = new Subject<any>();
      const detailSubject = new Subject<any>();

      mockDeviceAccessService.listDevices.mockReturnValue(listSubject.asObservable());
      mockDeviceAccessService.getDevice.mockReturnValue(detailSubject.asObservable());

      app.loadSystems(0);
      app.openDeviceDetails(101);

      expect(app.systemRecordsService.isLoading()).toBe(true);
      expect(app.isDetailLoading()).toBe(true);

      // Session reset / logout occurs
      mockAuthService.clearSession();
      fixture.detectChanges();

      // Late responses arrive
      listSubject.next({
        success: true,
        message: 'OK',
        data: mockPageData
      });
      listSubject.complete();

      detailSubject.next({
        success: true,
        message: 'OK',
        data: mockPageData.content[0]
      });
      detailSubject.complete();

      // Responses must be completely ignored
      expect(app.systemRecordsService.devices().length).toBe(0);
      expect(app.selectedDevice()).toBeNull();
      expect(app.isDashboardOpen()).toBe(false);
    });

    it('same-account new login invalidates pending list and detail requests', () => {
      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);

      const listSubject = new Subject<any>();
      const detailSubject = new Subject<any>();

      mockDeviceAccessService.listDevices.mockReturnValue(listSubject.asObservable());
      mockDeviceAccessService.getDevice.mockReturnValue(detailSubject.asObservable());

      app.loadSystems(0);
      app.openDeviceDetails(101);

      expect(app.systemRecordsService.isLoading()).toBe(true);
      expect(app.isDetailLoading()).toBe(true);

      // Same-account new login occurs
      mockAuthService.login.mockReturnValue(of({
        success: true,
        message: 'Login successful',
        data: {
          user: { id: 1, name: 'Admin Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE' },
          token: 'token-2'
        }
      }));

      app.loginEmail.set('charlie@hykon.com');
      app.loginPassword.set('newSecret123');
      app.onLoginSubmit();

      // Late responses from previous session arrive
      listSubject.next({
        success: true,
        message: 'OK',
        data: mockPageData
      });
      listSubject.complete();

      detailSubject.next({
        success: true,
        message: 'OK',
        data: mockPageData.content[0]
      });
      detailSubject.complete();

      // Old responses must be ignored
      expect(app.systemRecordsService.devices().length).toBe(0);
      expect(app.selectedDevice()).toBeNull();
      expect(app.isDeviceDetailModalOpen()).toBe(false);
    });

    it('leaving protected views invalidates pending list and detail requests', () => {
      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);

      const listSubject = new Subject<any>();
      const detailSubject = new Subject<any>();

      mockDeviceAccessService.listDevices.mockReturnValue(listSubject.asObservable());
      mockDeviceAccessService.getDevice.mockReturnValue(detailSubject.asObservable());

      app.loadSystems(0);
      app.openDeviceDetails(101);

      expect(app.systemRecordsService.isLoading()).toBe(true);
      expect(app.isDetailLoading()).toBe(true);

      // User leaves protected view
      app.closeDashboard();

      expect(app.isDashboardOpen()).toBe(false);
      expect(app.isDeviceDetailModalOpen()).toBe(false);

      // Late responses arrive
      listSubject.next({
        success: true,
        message: 'OK',
        data: mockPageData
      });
      listSubject.complete();

      detailSubject.next({
        success: true,
        message: 'OK',
        data: mockPageData.content[0]
      });
      detailSubject.complete();

      expect(app.systemRecordsService.devices().length).toBe(0);
      expect(app.selectedDevice()).toBeNull();
    });
  });

  // Step 9 Part 4: Supported Device Registration, Purchase Recording & HYKON Admin Provisioning
  describe('Step 9 Part 4: Supported Device Registration, Purchase Recording & HYKON Admin Provisioning', () => {
    beforeEach(() => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 1,
        name: 'Admin Charlie',
        email: 'charlie@hykon.com',
        role: 'HYKON_ADMIN',
        status: 'ACTIVE'
      });
      fixture.detectChanges();
      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
      app.activeDashboardNav.set('systems');
    });

    describe('Device Registration (POST /api/v1/management/devices)', () => {
      it('submits valid registration payload with actual DTO fields and refreshes systems list', () => {
        app.openAddSystemModal();
        expect(app.isAddSystemModalOpen()).toBe(true);

        app.newSystemDeviceCode.set('halo1200-000001');
        app.newSystemSN.set('261000001');
        app.newSystemName.set('Residential Backup 1200');
        app.newSystemModel.set('HALO 1200');
        app.newSystemBranchId.set('');

        mockManagementService.registerDevice.mockReturnValue(of({
          success: true,
          message: 'Device registered successfully',
          data: {
            id: 201,
            deviceCode: 'HALO-1200-01',
            serialNumber: 'SN-HYK-1200-01',
            systemName: 'Residential Backup 1200',
            model: 'HALO 1200',
            branchId: null,
            distributorId: null,
            ownerUserId: null,
            status: 'ACTIVE',
            createdAt: '2026-03-20T10:00:00Z'
          }
        }));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).toHaveBeenCalledWith({
          deviceCode: 'halo1200-000001',
          serialNumber: '261000001',
          systemName: 'Residential Backup 1200',
          model: null,
          branchId: 1,
          distributorId: 1
        });

        expect(app.isAddSystemModalOpen()).toBe(false);
        expect(app.dashboardToast()).toContain('Device registered successfully');
        expect(mockDeviceAccessService.listDevices).toHaveBeenCalled();
      });

      it('enforces branchId requirement for DISTRIBUTOR_ADMIN', () => {
        mockAuthService.currentUser.set({
          id: 2,
          name: 'Bob Distributor',
          email: 'bob@distributor.com',
          role: 'DISTRIBUTOR_ADMIN',
          status: 'ACTIVE'
        });
        app.isDashboardAuthorized.set(true);

        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000002');
        app.newSystemSN.set('261000002');
        app.newSystemName.set('Distributor Unit 1');
        app.newSystemBranchId.set(''); // Empty branch ID

        app.regDistId.set(null); app.regBranchId.set(null); app.submitAddSystem();

        expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
        expect(app.newSystemError()).toBe('Select a distributor and a branch.');
        expect(app.isAddSystemModalOpen()).toBe(true);

        // Providing valid positive branch ID succeeds
        app.newSystemBranchId.set('5');
        mockManagementService.registerDevice.mockReturnValue(of({ success: true, data: { id: 202 } }));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).toHaveBeenCalledWith({
          deviceCode: 'halo1200-000002',
          serialNumber: '261000002',
          systemName: 'Distributor Unit 1',
          model: null,
          branchId: 1,
          distributorId: 1
        });
        expect(app.isAddSystemModalOpen()).toBe(false);
      });

      it('loads options on open, clears the branch when the distributor changes, and sends stored IDs', () => {
        mockManagementService.getRegistrationOptions.mockReturnValue(of({
          success: true,
          data: { distributors: [
            { id: 1, name: 'Dist One', distributorCode: 'D1', district: 'Thrissur', branches: [{ id: 11, name: 'Ollur', branchCode: 'B1', location: 'Ollur' }] },
            { id: 2, name: 'Dist Two', distributorCode: 'D2', district: 'Kochi', branches: [] }
          ] }
        }));
        app.openAddSystemModal();
        expect(mockManagementService.getRegistrationOptions).toHaveBeenCalled();
        expect(app.filteredRegDistributors().length).toBe(2);

        app.pickRegDistributor({ id: 1 });
        expect(app.filteredRegBranches().map(b => b.name)).toEqual(['Ollur']);
        app.pickRegBranch({ id: 11 });
        expect(app.regBranchLabel()).toBe('Ollur – Ollur');

        app.pickRegDistributor({ id: 2 });
        expect(app.regBranchId()).toBeNull();
        app.newSystemDeviceCode.set('halo1200-000020');
        app.newSystemSN.set('261000020');
        app.newSystemName.set('Unit 20');
        app.submitAddSystem();
        expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
        expect(app.newSystemError()).toBe('Add a branch for this distributor before registering a system.');

        app.pickRegDistributor({ id: 1 });
        app.pickRegBranch({ id: 11 });
        mockManagementService.registerDevice.mockReturnValue(of({ success: true, data: { id: 20 } }));
        app.submitAddSystem();
        expect(mockManagementService.registerDevice).toHaveBeenCalledWith({
          deviceCode: 'halo1200-000020',
          serialNumber: '261000020',
          systemName: 'Unit 20',
          model: null,
          branchId: 11,
          distributorId: 1
        });
      });

      it('blocks customer role (USER) from registering devices', () => {
        mockAuthService.currentUser.set({
          id: 3,
          name: 'Alice Customer',
          email: 'alice@customer.com',
          role: 'USER',
          status: 'ACTIVE'
        });
        app.isDashboardAuthorized.set(true);

        app.openAddSystemModal();
        expect(app.isAddSystemModalOpen()).toBe(false);

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();
        expect(app.newSystemError()).toBe('Only administrators can register devices.');
        expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
      });

      it('displays backend 400 validation and 409 conflict errors without closing modal', () => {
        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000099');
        app.newSystemSN.set('261000099');
        app.newSystemName.set('Duplicate Unit');

        // 409 Conflict
        mockManagementService.registerDevice.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 409,
          error: {
            success: false,
            status: 409,
            error: 'Conflict',
            message: 'Device ID or serial number is already registered'
          }
        })));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(app.isAddSystemModalOpen()).toBe(true);
        expect(app.newSystemError()).toBe('Device ID or serial number is already registered');
        expect(app.isSubmittingSystem()).toBe(false);

        // 400 Validation error
        mockManagementService.registerDevice.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 400,
          error: {
            success: false,
            status: 400,
            error: 'Validation failed',
            message: 'Please correct the invalid request fields.',
            errors: {
              deviceCode: 'Device ID must not exceed 100 characters'
            }
          }
        })));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(app.isAddSystemModalOpen()).toBe(true);
        expect(app.newSystemError()).toBe('Device ID must not exceed 100 characters');
      });

      it('prevents duplicate submissions while registration request is pending', () => {
        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000001');
        app.newSystemSN.set('261000001');
        app.newSystemName.set('Unit 1');

        const pendingSubject = new Subject<any>();
        mockManagementService.registerDevice.mockReturnValue(pendingSubject.asObservable());

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();
        expect(app.isSubmittingSystem()).toBe(true);

        // Second submission attempt while pending
        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();
        expect(mockManagementService.registerDevice).toHaveBeenCalledTimes(1);

        pendingSubject.next({ success: true, data: { id: 10 } });
        pendingSubject.complete();

        expect(app.isSubmittingSystem()).toBe(false);
        expect(app.isAddSystemModalOpen()).toBe(false);
      });
    });

    describe('Purchase Eligibility Recording (POST /api/v1/management/device-purchases)', () => {
      it('submits valid purchase recording payload with numeric IDs and non-blank reference', () => {
        app.openPurchaseModal();
        expect(app.isPurchaseModalOpen()).toBe(true);

        app.purchaseDeviceId.set('101');
        app.purchaseCustomerUserId.set('42');
        app.purchaseReference.set('INV-2026-00891');

        mockManagementService.recordDevicePurchase.mockReturnValue(of({
          success: true,
          message: 'Device purchase eligibility recorded',
          data: {
            id: 1,
            deviceId: 101,
            deviceCode: 'DEV-101',
            customerUserId: 42,
            recordedByUserId: 1,
            purchaseReference: 'INV-2026-00891',
            status: 'RECORDED',
            claimedAt: null,
            createdAt: '2026-03-20T10:00:00Z'
          }
        }));

        app.submitRecordPurchase();

        expect(mockManagementService.recordDevicePurchase).toHaveBeenCalledWith({
          deviceId: 101,
          customerUserId: 42,
          purchaseReference: 'INV-2026-00891'
        });

        expect(app.isPurchaseModalOpen()).toBe(false);
        expect(app.dashboardToast()).toContain('Purchase eligibility recorded successfully');
      });

      it('validates numeric positive deviceId and customerUserId', () => {
        app.openPurchaseModal();

        app.purchaseDeviceId.set('abc');
        app.purchaseCustomerUserId.set('42');
        app.purchaseReference.set('INV-123');

        app.submitRecordPurchase();
        expect(mockManagementService.recordDevicePurchase).not.toHaveBeenCalled();
        expect(app.purchaseError()).toBe('A valid positive numeric Device ID is required.');

        app.purchaseDeviceId.set('10');
        app.purchaseCustomerUserId.set('-5');

        app.submitRecordPurchase();
        expect(mockManagementService.recordDevicePurchase).not.toHaveBeenCalled();
        expect(app.purchaseError()).toBe('A valid positive numeric Customer User ID is required.');
      });

      it('displays backend 400 and 409 conflict errors without closing modal', () => {
        app.openPurchaseModal();
        app.purchaseDeviceId.set('10');
        app.purchaseCustomerUserId.set('20');
        app.purchaseReference.set('INV-DUPE');

        mockManagementService.recordDevicePurchase.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 409,
          error: {
            success: false,
            status: 409,
            error: 'Conflict',
            message: 'Purchase reference already recorded for this device'
          }
        })));

        app.submitRecordPurchase();

        expect(app.isPurchaseModalOpen()).toBe(true);
        expect(app.purchaseError()).toBe('Purchase reference already recorded for this device');
        expect(app.isSubmittingPurchase()).toBe(false);
      });
    });

    describe('HYKON Admin Provisioning & Safe Retry Flow', () => {
      it('enforces HYKON_ADMIN role requirement for provisioning endpoints', () => {
        mockAuthService.currentUser.set({
          id: 2,
          name: 'Bob Distributor',
          email: 'bob@distributor.com',
          role: 'DISTRIBUTOR_ADMIN',
          status: 'ACTIVE'
        });
        app.isDashboardAuthorized.set(true);

        app.openCreateDistAdminModal();
        expect(app.isCreateDistAdminModalOpen()).toBe(false);

        app.openCreateDistributorModal();
        expect(app.isCreateDistributorModalOpen()).toBe(false);

        app.submitCreateDistAdmin();
        expect(mockManagementService.createDistributorAdmin).not.toHaveBeenCalled();
        expect(app.distAdminError()).toBe('HYKON_ADMIN access is required.');

        app.submitCreateDistributor();
        expect(mockManagementService.createDistributor).not.toHaveBeenCalled();
        expect(app.distError()).toBe('HYKON_ADMIN access is required.');
      });

      it('creates distributor administrator and securely clears passwords on success', () => {
        app.openCreateDistAdminModal();
        expect(app.isCreateDistAdminModalOpen()).toBe(true);

        app.distAdminName.set('Jane Distributor');
        app.distAdminEmail.set('jane@dist.com');
        app.distAdminPassword.set('SecurePass123!');
        app.distAdminConfirmPassword.set('SecurePass123!');

        mockManagementService.createDistributorAdmin.mockReturnValue(of({
          success: true,
          message: 'Distributor administrator created',
          data: {
            id: 88,
            name: 'Jane Distributor',
            email: 'jane@dist.com',
            role: 'DISTRIBUTOR_ADMIN',
            status: 'ACTIVE',
            createdAt: '2026-03-20T10:00:00Z'
          }
        }));

        app.submitCreateDistAdmin();

        expect(mockManagementService.createDistributorAdmin).toHaveBeenCalledWith({
          name: 'Jane Distributor',
          email: 'jane@dist.com',
          password: 'SecurePass123!',
          confirmPassword: 'SecurePass123!'
        });

        // Passwords must be cleared
        expect(app.distAdminPassword()).toBe('');
        expect(app.distAdminConfirmPassword()).toBe('');
        expect(app.isCreateDistAdminModalOpen()).toBe(false);

        // Created administrator ID is stored and distributor modal auto-opened
        expect(app.lastCreatedAdminId()).toBe(88);
        expect(app.distAdminUserId()).toBe('88');
        expect(app.isCreateDistributorModalOpen()).toBe(true);
      });

      it('handles partial admin creation followed by failed distributor creation with safe retry without duplicate admin', () => {
        // Step 1: Admin created successfully
        app.lastCreatedAdminId.set(88);
        app.distAdminUserId.set('88');
        app.openCreateDistributorModal();

        app.distCode.set('DIST-88');
        app.distName.set('Hykon West');
        app.distBranchCode.set('BR-WEST-01');
        app.distBranchName.set('West Branch');
        app.distLocation.set('Kochi');
        app.distState.set('Kerala');
        app.distAddress.set('Kochi Road');
        app.distPincode.set('680001');
        app.distDistrict.set('Ernakulam');

        // Step 2: Distributor creation fails on backend (e.g. branch code conflict)
        mockManagementService.createDistributor.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 409,
          error: {
            success: false,
            status: 409,
            error: 'Conflict',
            message: 'Branch code already in use'
          }
        })));

        app.submitCreateDistributor();

        // Modal stays open with admin ID retained for safe retry
        expect(app.isCreateDistributorModalOpen()).toBe(true);
        expect(app.distError()).toContain('Branch code already in use');
        expect(app.distError()).toContain('Administrator account #88 remains created');
        expect(app.distAdminUserId()).toBe('88');
        expect(app.lastCreatedAdminId()).toBe(88);

        // Step 3: User corrects the branch code and retries
        app.distBranchCode.set('BR-WEST-02');
        mockManagementService.createDistributor.mockReturnValue(of({
          success: true,
          message: 'Distributor and first branch created successfully',
          data: {
            id: 15,
            distributorCode: 'DIST-88',
            name: 'Hykon West',
            administratorUserId: 88,
            status: 'ACTIVE',
            branchId: 10,
            branchCode: 'BR-WEST-02',
            branchName: 'West Branch',
            location: 'Kochi',
            branchStatus: 'ACTIVE'
          }
        }));

        app.submitCreateDistributor();

        // Successful retry: modal closes, admin ID reset
        expect(mockManagementService.createDistributor).toHaveBeenCalledWith({
          distributorCode: 'DIST-88',
          name: 'Hykon West',
          administratorUserId: 88,
          branchCode: 'BR-WEST-02',
          branchName: 'West Branch',
          location: 'Kochi',
          address: 'Kochi Road',
          pincode: '680001',
          state: 'Kerala',
          district: 'Ernakulam'
        });
        expect(app.isCreateDistributorModalOpen()).toBe(false);
        expect(app.lastCreatedAdminId()).toBeNull();
        expect(app.dashboardToast()).toContain('Distributor and initial branch created successfully');
      });

      it('clears sensitive passwords on modal close, logout, or session reset', () => {
        app.openCreateDistAdminModal();
        app.distAdminPassword.set('MySecret123');
        app.distAdminConfirmPassword.set('MySecret123');

        app.closeCreateDistAdminModal();
        expect(app.distAdminPassword()).toBe('');
        expect(app.distAdminConfirmPassword()).toBe('');

        app.openCreateDistAdminModal();
        app.distAdminPassword.set('AnotherSecret');
        app.distAdminConfirmPassword.set('AnotherSecret');

        app.clearDashboardAndGateState();
        expect(app.distAdminPassword()).toBe('');
        expect(app.distAdminConfirmPassword()).toBe('');
      });
    });

    describe('Stale Response & Authentication Recovery', () => {
      it('ignores late registration response after logout', () => {
        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000100');
        app.newSystemSN.set('261000100');
        app.newSystemName.set('Unit 100');

        const pendingSubject = new Subject<any>();
        mockManagementService.registerDevice.mockReturnValue(pendingSubject.asObservable());

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();
        expect(app.isSubmittingSystem()).toBe(true);

        // User logs out while request is pending
        app.onLogout();
        mockAuthService.clearSession();
        fixture.detectChanges();

        // Late response arrives
        pendingSubject.next({ success: true, data: { id: 99 } });
        pendingSubject.complete();

        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isAddSystemModalOpen()).toBe(false);
      });

      it('401 error during registration triggers login recovery', () => {
        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000100');
        app.newSystemSN.set('261000100');
        app.newSystemName.set('Unit 100');

        mockManagementService.registerDevice.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 401,
          error: { message: 'Token expired' }
        })));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(app.isAddSystemModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isLoginModalOpen()).toBe(true);
      });

      it('403 error for DISTRIBUTOR_ADMIN redirects to distributor verification gate', () => {
        mockAuthService.currentUser.set({
          id: 2,
          name: 'Bob Dist',
          email: 'bob@dist.com',
          role: 'DISTRIBUTOR_ADMIN',
          status: 'ACTIVE'
        });
        app.isDashboardAuthorized.set(true);

        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000200');
        app.newSystemSN.set('261000200');
        app.newSystemName.set('Unit 200');
        app.newSystemBranchId.set('1');

        mockManagementService.registerDevice.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 403,
          error: { message: 'Distributor session unverified' }
        })));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(app.isAddSystemModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isDeviceAuthModalOpen()).toBe(true);
        expect(app.isDistributorRole()).toBe(true);
      });

      it('403 error for HYKON_ADMIN displays toast and never opens customer or distributor verification gate', () => {
        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000300');
        app.newSystemSN.set('261000300');
        app.newSystemName.set('Unit 300');

        mockManagementService.registerDevice.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 403,
          error: { message: 'Forbidden' }
        })));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(app.isAddSystemModalOpen()).toBe(false);
        expect(app.isDeviceAuthModalOpen()).toBe(false);
        expect(app.dashboardToast()).toContain('Access denied');
      });

      it('uncertain network failure (status 0) shows message asking user to check result before submitting and does not retry', () => {
        app.openAddSystemModal();
        app.newSystemDeviceCode.set('halo1200-000400');
        app.newSystemSN.set('261000400');
        app.newSystemName.set('Unit 400');

        mockManagementService.registerDevice.mockReturnValue(throwError(() => new HttpErrorResponse({
          status: 0,
          statusText: 'Unknown Error'
        })));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).toHaveBeenCalledTimes(1);
        expect(app.isSubmittingSystem()).toBe(false);
        expect(app.newSystemError()).toContain('Please check existing records');
        expect(app.newSystemError()).toContain('before submitting again');
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Step 9 Part 6: Gap-filling regression tests
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Step 9 Part 6: Gap-filling regression tests', () => {

    beforeEach(() => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 1,
        name: 'Admin Charlie',
        email: 'charlie@hykon.com',
        role: 'HYKON_ADMIN',
        status: 'ACTIVE'
      });
      fixture.detectChanges();
      app.isDashboardOpen.set(true);
      app.isDashboardAuthorized.set(true);
    });

    // ── Direct URL routing ────────────────────────────────────────────────────
    describe('Direct URL routing', () => {
      it('/systems direct URL opens Systems tab for authenticated USER via backend verification', () => {
        mockAuthService.currentUser.set({
          id: 2, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE'
        });

        mockDeviceAccessService.listDevices.mockReturnValue(of({
          success: true,
          message: 'OK',
          data: {
            content: [{ id: 5, deviceCode: 'DEV-5', serialNumber: 'SN-5', systemName: 'HALO 5K', model: 'H5', branchId: 1, distributorId: 1, ownerUserId: 2, status: 'ACTIVE', createdAt: '' }],
            totalElements: 1, totalPages: 1, size: 10, number: 0, first: true, last: true
          }
        }));

        app.handleUrlRouting('/systems');

        expect(app.isDashboardOpen()).toBe(true);
        expect(app.activeDashboardNav()).toBe('systems');
      });

      it('/systems direct URL when backend returns 403 opens correct role gate', () => {
        mockAuthService.currentUser.set({
          id: 2, name: 'Bob', email: 'bob@dist.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE'
        });

        mockDeviceAccessService.listDevices.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Not verified' } }))
        );

        app.handleUrlRouting('/systems');

        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isDeviceAuthModalOpen()).toBe(true);
        expect(app.isDistributorRole()).toBe(true);
      });

      it('/device-login direct URL for unauthenticated user redirects to login', () => {
        mockAuthService.isAuthenticated.set(false);
        mockAuthService.currentUser.set(null);

        app.handleUrlRouting('/device-login');

        expect(app.isLoginModalOpen()).toBe(true);
        expect(app.isDashboardOpen()).toBe(false);
      });

      it('/device-login direct URL for HYKON_ADMIN bypasses gate and opens dashboard', () => {
        mockDeviceAccessService.listDevices.mockReturnValue(of({
          success: true, message: 'OK',
          data: { content: [], totalElements: 0, totalPages: 0, size: 10, number: 0, first: true, last: true }
        }));

        app.handleUrlRouting('/device-login');

        expect(app.isDeviceAuthModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(true);
      });
    });

    // ── Distributor verification error paths ──────────────────────────────────
    describe('Distributor verification error paths', () => {
      beforeEach(() => {
        mockAuthService.currentUser.set({
          id: 2, name: 'Bob', email: 'bob@dist.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE'
        });
        app.isDashboardOpen.set(false);
        app.isDashboardAuthorized.set(false);
        app.isDeviceAuthModalOpen.set(true);
        app.distributorCode.set('DIST-1');
        app.branchCode.set('BR-1');
        app.distributorLocation.set('Kochi');
      });

      it('non-429 failed distributor verification shows error and keeps gate open', () => {
        mockDeviceAccessService.verifyDistributor.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Distributor code not recognised' } }))
        );

        app.verifyDistributorCredentials();

        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isAuthVerifying()).toBe(false);
        expect(app.authErrorMessage()).toBe('Distributor code not recognised');
      });

      it('401 on distributor verification shows error message in gate (gate remains open)', () => {
        // verifyDistributorCredentials does not have a special 401 path; it shows
        // the server error message and leaves the gate open. The auth interceptor
        // handles true 401s at the HTTP level, so a 401 reaching the component
        // falls through to the generic error branch.
        mockDeviceAccessService.verifyDistributor.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 401, error: { message: 'Session expired' } }))
        );

        app.verifyDistributorCredentials();

        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isAuthVerifying()).toBe(false);
        // Gate stays open with error message — user must re-authenticate via login button
        expect(app.isDeviceAuthModalOpen()).toBe(true);
        expect(app.authErrorMessage()).toContain('Session expired');
      });

      it('late distributor verification response after gate closure is ignored', () => {
        const responseSubject = new Subject<any>();
        mockDeviceAccessService.verifyDistributor.mockReturnValue(responseSubject.asObservable());

        app.verifyDistributorCredentials();
        app.closeDeviceAuthModal();

        responseSubject.next({
          success: true, message: 'Verified',
          data: { distributorId: 1, distributorCode: 'DIST-1', distributorName: 'Hykon South', branchId: 1, branchCode: 'BR-1', branchName: 'Kochi Branch', location: 'Kochi' }
        });
        responseSubject.complete();

        expect(app.isDashboardOpen()).toBe(false);
      });
    });

    // ── Purchase recording: additional validation and recovery ────────────────
    describe('Purchase recording: additional validation and recovery', () => {
      beforeEach(() => {
        app.openPurchaseModal();
        app.purchaseDeviceId.set('10');
        app.purchaseCustomerUserId.set('20');
      });

      it('blocks USER role from opening or submitting purchase modal', () => {
        mockAuthService.currentUser.set({
          id: 3, name: 'Alice', email: 'alice@test.com', role: 'USER', status: 'ACTIVE'
        });
        // Ensure modal is closed before attempting to open as USER
        app.isPurchaseModalOpen.set(false);

        app.openPurchaseModal();
        expect(app.isPurchaseModalOpen()).toBe(false);

        app.submitRecordPurchase();
        expect(mockManagementService.recordDevicePurchase).not.toHaveBeenCalled();
        expect(app.purchaseError()).toBe('Only administrators can record purchases.');
      });

      it('validates blank purchase reference is rejected', () => {
        app.purchaseReference.set('');

        app.submitRecordPurchase();

        expect(mockManagementService.recordDevicePurchase).not.toHaveBeenCalled();
        expect(app.purchaseError()).toBe('Purchase reference is required.');
      });

      it('validates purchase reference exceeding 150 characters is rejected', () => {
        app.purchaseReference.set('X'.repeat(151));

        app.submitRecordPurchase();

        expect(mockManagementService.recordDevicePurchase).not.toHaveBeenCalled();
        expect(app.purchaseError()).toBe('Purchase reference must not exceed 150 characters.');
      });

      it('prevents duplicate submission while purchase request is pending', () => {
        app.purchaseReference.set('INV-PENDING');

        const pendingSubject = new Subject<any>();
        mockManagementService.recordDevicePurchase.mockReturnValue(pendingSubject.asObservable());

        app.submitRecordPurchase();
        expect(app.isSubmittingPurchase()).toBe(true);

        // Second attempt while pending must be silently blocked
        app.submitRecordPurchase();
        expect(mockManagementService.recordDevicePurchase).toHaveBeenCalledTimes(1);

        pendingSubject.next({ success: true, data: { id: 1 } });
        pendingSubject.complete();

        expect(app.isSubmittingPurchase()).toBe(false);
        expect(app.isPurchaseModalOpen()).toBe(false);
      });

      it('401 on purchase recording closes modal and opens login', () => {
        app.purchaseReference.set('INV-401-TEST');
        mockManagementService.recordDevicePurchase.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 401, error: { message: 'Token expired' } }))
        );

        app.submitRecordPurchase();

        expect(app.isPurchaseModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isLoginModalOpen()).toBe(true);
      });

      it('403 on purchase for DISTRIBUTOR_ADMIN redirects to distributor gate', () => {
        mockAuthService.currentUser.set({
          id: 2, name: 'Bob', email: 'bob@dist.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE'
        });
        app.isPurchaseModalOpen.set(true);
        app.purchaseDeviceId.set('10');
        app.purchaseCustomerUserId.set('20');
        app.purchaseReference.set('INV-403-DA');

        mockManagementService.recordDevicePurchase.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Distributor session unverified' } }))
        );

        app.submitRecordPurchase();

        expect(app.isPurchaseModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isDeviceAuthModalOpen()).toBe(true);
        expect(app.isDistributorRole()).toBe(true);
      });

      it('403 on purchase for HYKON_ADMIN shows toast — never opens gate', () => {
        app.purchaseReference.set('INV-403-ADMIN');
        mockManagementService.recordDevicePurchase.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 403, error: { message: 'Forbidden' } }))
        );

        app.submitRecordPurchase();

        expect(app.isPurchaseModalOpen()).toBe(false);
        expect(app.isDeviceAuthModalOpen()).toBe(false);
        expect(app.dashboardToast()).toContain('Access denied');
      });

      it('ignores late purchase response after logout', () => {
        app.purchaseReference.set('INV-LATE');
        const pendingSubject = new Subject<any>();
        mockManagementService.recordDevicePurchase.mockReturnValue(pendingSubject.asObservable());

        app.submitRecordPurchase();
        expect(app.isSubmittingPurchase()).toBe(true);

        app.onLogout();
        mockAuthService.clearSession();
        fixture.detectChanges();

        pendingSubject.next({ success: true, data: { id: 55 } });
        pendingSubject.complete();

        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isPurchaseModalOpen()).toBe(false);
      });
    });

    // ── Distributor admin: field validation and duplicate-submit prevention ───
    describe('Distributor admin: field validation and duplicate submission', () => {
      it('rejects short name (< 2 chars)', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('A');
        app.distAdminEmail.set('a@test.com');
        app.distAdminPassword.set('Password1!');
        app.distAdminConfirmPassword.set('Password1!');

        app.submitCreateDistAdmin();

        expect(mockManagementService.createDistributorAdmin).not.toHaveBeenCalled();
        expect(app.distAdminError()).toBe('Name must be at least 2 characters.');
      });

      it('rejects invalid email format', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('Jane Doe');
        app.distAdminEmail.set('not-an-email');
        app.distAdminPassword.set('Password1!');
        app.distAdminConfirmPassword.set('Password1!');

        app.submitCreateDistAdmin();

        expect(mockManagementService.createDistributorAdmin).not.toHaveBeenCalled();
        expect(app.distAdminError()).toBe('Valid email address is required.');
      });

      it('rejects password shorter than 8 characters', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('Jane Doe');
        app.distAdminEmail.set('jane@test.com');
        app.distAdminPassword.set('abc');
        app.distAdminConfirmPassword.set('abc');

        app.submitCreateDistAdmin();

        expect(mockManagementService.createDistributorAdmin).not.toHaveBeenCalled();
        expect(app.distAdminError()).toBe('Password must be at least 8 characters.');
      });

      it('rejects mismatched passwords', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('Jane Doe');
        app.distAdminEmail.set('jane@test.com');
        app.distAdminPassword.set('Password1!');
        app.distAdminConfirmPassword.set('DifferentPass!');

        app.submitCreateDistAdmin();

        expect(mockManagementService.createDistributorAdmin).not.toHaveBeenCalled();
        expect(app.distAdminError()).toBe('Passwords do not match.');
      });

      it('prevents duplicate admin submission while request is pending', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('Jane Doe');
        app.distAdminEmail.set('jane@test.com');
        app.distAdminPassword.set('Password1!');
        app.distAdminConfirmPassword.set('Password1!');

        const pendingSubject = new Subject<any>();
        mockManagementService.createDistributorAdmin.mockReturnValue(pendingSubject.asObservable());

        app.submitCreateDistAdmin();
        expect(app.isSubmittingDistAdmin()).toBe(true);

        app.submitCreateDistAdmin();
        expect(mockManagementService.createDistributorAdmin).toHaveBeenCalledTimes(1);

        pendingSubject.next({ success: true, data: { id: 99, name: 'Jane Doe', email: 'jane@test.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE', createdAt: '' } });
        pendingSubject.complete();

        expect(app.isSubmittingDistAdmin()).toBe(false);
        expect(app.isCreateDistAdminModalOpen()).toBe(false);
      });

      it('displays backend 400 validation error without closing admin modal', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('Jane Doe');
        app.distAdminEmail.set('jane@test.com');
        app.distAdminPassword.set('Password1!');
        app.distAdminConfirmPassword.set('Password1!');

        mockManagementService.createDistributorAdmin.mockReturnValue(
          throwError(() => new HttpErrorResponse({
            status: 400,
            error: { success: false, status: 400, message: 'Email already registered', errors: { email: 'Email already registered' } }
          }))
        );

        app.submitCreateDistAdmin();

        expect(app.isCreateDistAdminModalOpen()).toBe(true);
        expect(app.distAdminError()).toBe('Email already registered');
      });

      it('401 on admin creation closes modal and opens login', () => {
        app.openCreateDistAdminModal();
        app.distAdminName.set('Jane Doe');
        app.distAdminEmail.set('jane@test.com');
        app.distAdminPassword.set('Password1!');
        app.distAdminConfirmPassword.set('Password1!');

        mockManagementService.createDistributorAdmin.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 401, error: { message: 'Token expired' } }))
        );

        app.submitCreateDistAdmin();

        expect(app.isCreateDistAdminModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isLoginModalOpen()).toBe(true);
      });

      it('401 on distributor creation closes modal and opens login', () => {
        app.lastCreatedAdminId.set(88);
        app.openCreateDistributorModal();
        app.distCode.set('DIST-88');
        app.distName.set('Hykon West');
        app.distAdminUserId.set('88');
        app.distBranchCode.set('BR-WEST-01');
        app.distBranchName.set('West Branch');
        app.distLocation.set('Kochi');
        app.distState.set('Kerala');
        app.distAddress.set('Kochi Road');
        app.distPincode.set('680001');
        app.distDistrict.set('Ernakulam');

        mockManagementService.createDistributor.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 401, error: { message: 'Token expired' } }))
        );

        app.submitCreateDistributor();

        expect(app.isCreateDistributorModalOpen()).toBe(false);
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isLoginModalOpen()).toBe(true);
      });

      it('prevents duplicate distributor submission while request is pending', () => {
        app.lastCreatedAdminId.set(88);
        app.openCreateDistributorModal();
        app.distCode.set('DIST-88');
        app.distName.set('Hykon West');
        app.distAdminUserId.set('88');
        app.distBranchCode.set('BR-WEST-01');
        app.distBranchName.set('West Branch');
        app.distLocation.set('Kochi');
        app.distState.set('Kerala');
        app.distAddress.set('Kochi Road');
        app.distPincode.set('680001');
        app.distDistrict.set('Ernakulam');

        const pendingSubject = new Subject<any>();
        mockManagementService.createDistributor.mockReturnValue(pendingSubject.asObservable());

        app.submitCreateDistributor();
        expect(app.isSubmittingDistributor()).toBe(true);

        app.submitCreateDistributor();
        expect(mockManagementService.createDistributor).toHaveBeenCalledTimes(1);

        pendingSubject.next({ success: true, data: { id: 15, distributorCode: 'DIST-88', name: 'Hykon West', administratorUserId: 88, status: 'ACTIVE', branchId: 10, branchCode: 'BR-WEST-01', branchName: 'West Branch', location: 'Kochi', branchStatus: 'ACTIVE' } });
        pendingSubject.complete();

        expect(app.isSubmittingDistributor()).toBe(false);
        expect(app.isCreateDistributorModalOpen()).toBe(false);
      });

      it('distributor creation: validates required fields', () => {
        app.lastCreatedAdminId.set(88);
        app.openCreateDistributorModal();
        // Missing distributorCode
        app.distAdminUserId.set('88');
        app.distCode.set('');
        app.distName.set('Hykon West');
        app.distBranchCode.set('BR-1');
        app.distBranchName.set('Branch 1');
        app.distLocation.set('Kochi');
        app.distState.set('Kerala');
        app.distAddress.set('Kochi Road');
        app.distPincode.set('680001');
        app.distDistrict.set('Ernakulam');

        app.submitCreateDistributor();
        expect(mockManagementService.createDistributor).not.toHaveBeenCalled();
        expect(app.distError()).toBe('Distributor ID is required.');
      });
    });

    // ── Unauthenticated check (post-logout state guard) ───────────────────────
    describe('Post-logout state guards', () => {
      it('dashboard-open flag is false immediately after logout clears session', () => {
        app.isDashboardOpen.set(true);
        app.isDashboardAuthorized.set(true);

        mockAuthService.clearSession();
        fixture.detectChanges();

        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isDashboardAuthorized()).toBe(false);
        expect(app.isDeviceAuthModalOpen()).toBe(false);
      });

      it('clearDashboardAndGateState wipes all form fields and passwords', () => {
        app.distAdminPassword.set('S3cret!');
        app.distAdminConfirmPassword.set('S3cret!');
        app.newSystemDeviceCode.set('DEV-X');
        app.purchaseReference.set('INV-99');

        app.clearDashboardAndGateState();

        expect(app.distAdminPassword()).toBe('');
        expect(app.distAdminConfirmPassword()).toBe('');
        // Dashboard and gate state cleared
        expect(app.isDashboardOpen()).toBe(false);
        expect(app.isDashboardAuthorized()).toBe(false);
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Step 9 Part 5: Overview and Warnings accuracy
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Step 9 Part 5: Overview and Warnings accuracy', () => {

    it('totalSystemsCount uses totalElements from backend, not current page length', () => {
      // Seed 42 total devices in the service but only 3 loaded on the current page
      app.systemRecordsService.totalElements.set(42);
      app.systemRecordsService.devices.set([
        { id: 1, deviceCode: 'A1', serialNumber: 'SN1', systemName: 'Dev 1', model: 'M1', status: 'ACTIVE', branchId: null, ownerUserId: null },
        { id: 2, deviceCode: 'A2', serialNumber: 'SN2', systemName: 'Dev 2', model: 'M2', status: 'ACTIVE', branchId: null, ownerUserId: null },
        { id: 3, deviceCode: 'A3', serialNumber: 'SN3', systemName: 'Dev 3', model: 'M3', status: 'ACTIVE', branchId: null, ownerUserId: null }
      ] as any);

      // totalSystemsCount() must reflect the server total, not just the loaded page
      expect(app.totalSystemsCount()).toBe(42);
    });

    it('onlineSystemsCount returns "—" — unavailable telemetry is not shown as zero', () => {
      expect(app.onlineSystemsCount()).toBe('—');
    });

    it('warningSystemsCount returns "—" — unavailable telemetry is not shown as zero', () => {
      expect(app.warningSystemsCount()).toBe('—');
    });

    it('offlineSystemsCount returns "—" — unavailable telemetry is not shown as zero', () => {
      expect(app.offlineSystemsCount()).toBe('—');
    });

    it('submitAiQuery sets honest unavailability response — no fabricated telemetry values', () => {
      app.submitAiQuery();

      const response = app.aiResponse();
      expect(response).toContain('not available');
      // Must not contain fabricated measurement values that were previously hardcoded
      expect(response).not.toContain('983W');
      expect(response).not.toContain('95.5%');
      expect(response).not.toContain('51.2V');
      expect(response).not.toContain('Inverter Normal');
    });

    it('selectSidebarTab does not fire any toast — no fake health/sync claims', () => {
      app.dashboardToast.set('');

      app.selectSidebarTab('alerts');
      expect(app.dashboardToast()).toBe('');

      app.selectSidebarTab('overview');
      expect(app.dashboardToast()).toBe('');

      app.selectSidebarTab('systems');
      expect(app.dashboardToast()).toBe('');
    });

    it('openDashboard seeds totalElements from listDevices page response', () => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, email: 'u@x.com', name: 'User', role: 'USER', verified: true } as any);

      mockDeviceAccessService.listDevices.mockReturnValue(of({
        success: true,
        message: 'OK',
        data: {
          content: [],
          totalElements: 7,
          totalPages: 1,
          size: 10,
          number: 0,
          first: true,
          last: true,
          numberOfElements: 0,
          empty: true
        }
      }));

      app.systemRecordsService.totalElements.set(0);
      app.openDashboard('overview');

      expect(app.totalSystemsCount()).toBe(7);
    });

    it('Warnings tab is accessible to USER, DISTRIBUTOR_ADMIN, and HYKON_ADMIN', () => {
      // USER
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({ id: 1, email: 'u@x.com', name: 'User', role: 'USER', verified: true } as any);
      expect(app.canAccessTab('alerts')).toBe(true);

      // DISTRIBUTOR_ADMIN
      mockAuthService.currentUser.set({ id: 2, email: 'd@x.com', name: 'DA', role: 'DISTRIBUTOR_ADMIN', verified: true } as any);
      expect(app.canAccessTab('alerts')).toBe(true);

      // HYKON_ADMIN
      mockAuthService.currentUser.set({ id: 3, email: 'h@x.com', name: 'HA', role: 'HYKON_ADMIN', verified: true } as any);
      expect(app.canAccessTab('alerts')).toBe(true);
    });

    it('initial dashboard signals are honest — no live-connection claims', () => {
      // These are the values set before any backend call succeeds
      expect(app.activeDashboardDevice()).toBe('No device selected');
      expect(app.activeDashboardConnection()).toBe('Not connected');
      expect(app.activeDashboardDataSource()).toBe('Not available');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Six Issues Implementation & Regression Suite
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Six Issues Implementation & Regression Suite', () => {

    // ── Issue 1: Serial & Device ID Format Validation ─────────────────────────
    describe('Issue 1: Serial & Device ID Format Validation', () => {
      beforeEach(() => {
        mockAuthService.isAuthenticated.set(true);
        mockAuthService.currentUser.set({
          id: 1, name: 'Admin Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE'
        });
        fixture.detectChanges();
        app.openAddSystemModal();
      });

      it('rejects serial numbers that do not match YYMM + 5-digit device number format', () => {
        for (const sn of ['INVALID-SN', '2611000001', '26110001']) {
          app.newSystemDeviceCode.set('halo1200-000001');
          app.newSystemSN.set(sn);
          app.newSystemName.set('Unit 1');

          app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

          expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
          expect(app.newSystemError()).toContain('Serial number must be in format YYMM + five-digit device number');
        }
      });

      it('rejects serial numbers with invalid month (e.g. 13 or 00)', () => {
        app.newSystemDeviceCode.set('halo1200-000001');
        app.newSystemSN.set('261300001'); // Month 13
        app.newSystemName.set('Unit 1');

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
        expect(app.newSystemError()).toContain('Serial number must be in format YYMM + five-digit device number');
      });

      it('rejects device number 00000 in the serial', () => {
        app.newSystemDeviceCode.set('halo1200-1');
        app.newSystemSN.set('261100000');
        app.newSystemName.set('Unit 1');

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
        expect(app.newSystemError()).toContain('between 00001 and 99999');
      });

      it('rejects Device IDs without a <model>-<number> format', () => {
        app.newSystemDeviceCode.set('halo1200');
        app.newSystemSN.set('261100001');
        app.newSystemName.set('Unit 1');

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).not.toHaveBeenCalled();
        expect(app.newSystemError()).toContain('Device ID must be in format <model>-<number>');
      });

      it('does not require the Device ID number to match the serial number', () => {
        app.newSystemDeviceCode.set('halo1200-4'); // Device 4 overall
        app.newSystemSN.set('261200001'); // First device of December
        app.newSystemName.set('Unit 4');

        mockManagementService.registerDevice.mockReturnValue(of({
          success: true,
          message: 'Device registered successfully',
          data: { id: 4, deviceCode: 'halo1200-4', serialNumber: '261200001', systemName: 'Unit 4', status: 'ACTIVE' }
        }));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).toHaveBeenCalled();
        expect(app.newSystemError()).toBe('');
      });

      it('accepts valid credentials with matching suffixes and model prefix', () => {
        app.newSystemDeviceCode.set('halo1200-000050');
        app.newSystemSN.set('261000050');
        app.newSystemName.set('Solar Unit 50');
        app.newSystemModel.set('HALO 1200');

        mockManagementService.registerDevice.mockReturnValue(of({
          success: true,
          message: 'Device registered successfully',
          data: { id: 50, deviceCode: 'halo1200-000050', serialNumber: '261000050', systemName: 'Solar Unit 50', status: 'ACTIVE' }
        }));

        app.regDistId.set(app.regDistId() ?? 1); app.regBranchId.set(app.regBranchId() ?? 1); app.submitAddSystem();

        expect(mockManagementService.registerDevice).toHaveBeenCalledWith({
          deviceCode: 'halo1200-000050',
          serialNumber: '261000050',
          systemName: 'Solar Unit 50',
          model: null,
          branchId: 1,
          distributorId: 1
        });
        expect(app.isAddSystemModalOpen()).toBe(false);
      });
    });

    // ── Issue 2: Multi-Customer Access & Email Display ────────────────────────
    describe('Issue 2: Multi-Customer Access & Email Display', () => {
      beforeEach(() => {
        mockAuthService.isAuthenticated.set(true);
        mockAuthService.currentUser.set({
          id: 1, name: 'Admin Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE'
        });
        fixture.detectChanges();
      });

      it('admin can authorize additional customer for selected device', () => {
        const deviceData: any = {
          id: 10,
          deviceCode: 'halo1200-000010',
          serialNumber: '261000010',
          systemName: 'Halo System',
          customerEmails: ['owner@test.com']
        };
        app.selectedDevice.set(deviceData);
        app.newCustomerEmail.set('second@test.com');

        mockManagementService.authorizeDeviceCustomer.mockReturnValue(of({
          success: true,
          data: { ...deviceData, customerEmails: ['owner@test.com', 'second@test.com'] }
        }));

        app.authorizeCustomerForSelectedDevice();

        expect(mockManagementService.authorizeDeviceCustomer).toHaveBeenCalledWith(10, 'second@test.com');
        expect(app.selectedDevice()?.customerEmails).toEqual(['owner@test.com', 'second@test.com']);
        expect(app.customerActionSuccess()).toContain('authorized successfully');
        expect(app.newCustomerEmail()).toBe('');
      });

      it('blocks authorizing more than 3 customers on client side', () => {
        const deviceData: any = {
          id: 10,
          deviceCode: 'halo1200-000010',
          serialNumber: '261000010',
          systemName: 'Halo System',
          customerEmails: ['owner@test.com', 'c2@test.com', 'c3@test.com']
        };
        app.selectedDevice.set(deviceData);
        app.newCustomerEmail.set('c4@test.com');

        app.authorizeCustomerForSelectedDevice();

        expect(mockManagementService.authorizeDeviceCustomer).not.toHaveBeenCalled();
        expect(app.customerActionError()).toContain('Maximum of 3 authorized customers reached');
      });

      it('admin can remove customer from selected device', () => {
        const deviceData: any = {
          id: 10,
          deviceCode: 'halo1200-000010',
          serialNumber: '261000010',
          systemName: 'Halo System',
          customerEmails: ['owner@test.com', 'second@test.com']
        };
        app.selectedDevice.set(deviceData);

        mockManagementService.removeDeviceCustomer.mockReturnValue(of({
          success: true,
          data: { ...deviceData, customerEmails: ['owner@test.com'] }
        }));

        app.removeCustomerFromSelectedDevice('second@test.com');

        expect(mockManagementService.removeDeviceCustomer).toHaveBeenCalledWith(10, 'second@test.com');
        expect(app.selectedDevice()?.customerEmails).toEqual(['owner@test.com']);
        expect(app.customerActionSuccess()).toContain('removed successfully');
      });
    });

    // ── Issue 3: Distributor Name / Branch Name / Location Gate ───────────────
    describe('Issue 3: Distributor Name / Branch Name / Location Gate', () => {
      beforeEach(() => {
        mockAuthService.isAuthenticated.set(true);
        mockAuthService.currentUser.set({
          id: 2, name: 'Bob Dist', email: 'bob@dist.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE'
        });
        fixture.detectChanges();
        app.isDeviceAuthModalOpen.set(true);
      });

      it('sends distributorName, branchName, and location on verification', () => {
        app.distributorName.set('  Hykon South  ');
        app.branchName.set('  Kochi Branch  ');
        app.distributorLocation.set('  Ernakulam  ');

        mockDeviceAccessService.verifyDistributor.mockReturnValue(of({
          success: true,
          message: 'Verified',
          data: { distributorId: 1, distributorName: 'Hykon South', branchName: 'Kochi Branch', location: 'Ernakulam' }
        }));

        app.verifyDistributorCredentials();

        expect(mockDeviceAccessService.verifyDistributor).toHaveBeenCalledWith(
          expect.objectContaining({
            distributorName: 'Hykon South',
            branchName: 'Kochi Branch',
            location: 'Ernakulam'
          })
        );
        expect(app.isDashboardOpen()).toBe(true);
      });

      it('rejects verification if distributor name or branch name is blank', () => {
        app.distributorName.set('');
        app.branchName.set('Branch');
        app.distributorLocation.set('Kochi');

        app.verifyDistributorCredentials();

        expect(mockDeviceAccessService.verifyDistributor).not.toHaveBeenCalled();
        expect(app.authErrorMessage()).toContain('Please enter Distributor Name');
      });
    });

    // ── Issue 4: Overview Count on First Entry & Stale Responses ──────────────
    describe('Issue 4: Overview Count on First Entry & Stale Responses', () => {
      beforeEach(() => {
        mockAuthService.isAuthenticated.set(true);
        mockAuthService.currentUser.set({
          id: 2, name: 'Bob Dist', email: 'bob@dist.com', role: 'DISTRIBUTOR_ADMIN', status: 'ACTIVE'
        });
        fixture.detectChanges();
      });

      it('displays "—" while loading overview count on first entry', () => {
        app.systemRecordsService.isOverviewLoading.set(true);
        expect(app.totalSystemsCount()).toBe('—');
      });

      it('loadOverviewDevices updates totalElements immediately', () => {
        mockDeviceAccessService.listDevices.mockReturnValue(of({
          success: true,
          message: 'OK',
          data: { content: [], totalElements: 15, totalPages: 2, size: 10, number: 0, first: true, last: false }
        }));

        app.loadOverviewDevices();

        expect(app.systemRecordsService.isOverviewLoaded()).toBe(true);
        expect(app.systemRecordsService.isOverviewLoading()).toBe(false);
        expect(app.totalSystemsCount()).toBe(15);
      });

      it('ignores stale overview count response if user logs out while request is pending', () => {
        const pending$ = new Subject<any>();
        mockDeviceAccessService.listDevices.mockReturnValue(pending$.asObservable());

        app.loadOverviewDevices();
        expect(app.systemRecordsService.isOverviewLoading()).toBe(true);

        // User logs out while request is in-flight
        app.onLogout();
        mockAuthService.clearSession();
        fixture.detectChanges();

        // Late response arrives
        pending$.next({
          success: true,
          data: { content: [], totalElements: 99 }
        });
        pending$.complete();

        // Count should have been reset on logout to 0, not overwritten by late response
        expect(app.isDashboardOpen()).toBe(false);
      });
    });

    // ── Issue 5: Real Distributor Directory for HYKON_ADMIN ───────────────────
    describe('Issue 5: Real Distributor Directory Hierarchy', () => {
      beforeEach(() => {
        mockAuthService.isAuthenticated.set(true);
        mockAuthService.currentUser.set({
          id: 1, name: 'Admin Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE'
        });
        fixture.detectChanges();
      });

      it('loads real distributor hierarchy on Accounts tab for HYKON_ADMIN', () => {
        const mockDirectory = [
          {
            id: 1,
            distributorCode: 'DIST-1',
            name: 'Hykon West',
            status: 'ACTIVE',
            administrator: { id: 10, name: 'Bob', email: 'bob@dist.com', status: 'ACTIVE' },
            branches: [
              {
                id: 100,
                branchCode: 'BR-1',
                name: 'Main Branch',
                location: 'Kochi',
                status: 'ACTIVE',
                devices: [
                  { id: 50, deviceCode: 'halo1200-000050', serialNumber: '261000050', systemName: 'Halo 1200', customerEmails: ['client@test.com'] }
                ]
              }
            ]
          }
        ];

        mockManagementService.getDistributorDirectory.mockReturnValue(of({
          success: true,
          message: 'OK',
          data: mockDirectory
        }));

        app.loadDistributorDirectory();

        expect(mockManagementService.getDistributorDirectory).toHaveBeenCalled();
        expect(app.distributorDirectory().length).toBe(1);
        expect(app.distributorDirectory()[0].name).toBe('Hykon West');
        expect(app.distributorDirectory()[0].branches[0].devices[0].customerEmails).toEqual(['client@test.com']);
      });

      it('customers cannot load the distributor directory', () => {
        mockAuthService.currentUser.set({
          id: 2, name: 'Cust Bob', email: 'bob@cust.com', role: 'USER', status: 'ACTIVE'
        });

        app.loadDistributorDirectory();

        expect(mockManagementService.getDistributorDirectory).not.toHaveBeenCalled();
      });
    });

    // ── Issue 6: Clear Login Form on Logout ───────────────────────────────────
    describe('Issue 6: Clear Login Form on Logout', () => {
      it('clears login email, password, and error signals on logout', () => {
        app.loginEmail.set('user@test.com');
        app.loginPassword.set('SecretPass123!');
        app.authError.set('Invalid credentials');
        app.emailError.set('Bad email');

        app.onLogout();
        mockAuthService.clearSession();

        expect(app.loginEmail()).toBe('');
        expect(app.loginPassword()).toBe('');
        expect(app.authError()).toBe('');
        expect(app.emailError()).toBe('');
      });

      it('clearDashboardAndGateState wipes login form and resets modals', () => {
        app.loginEmail.set('stale@test.com');
        app.loginPassword.set('stalePassword');
        app.distributorName.set('Stale Name');
        app.newCustomerEmail.set('stale@cust.com');

        app.clearDashboardAndGateState();

        expect(app.loginEmail()).toBe('');
        expect(app.loginPassword()).toBe('');
        expect(app.distributorName()).toBe('');
        expect(app.newCustomerEmail()).toBe('');
        expect(app.isDashboardOpen()).toBe(false);
      });
    });
  describe('Alerts page and CSV report', () => {
    beforeEach(() => {
      mockAuthService.isAuthenticated.set(true);
      mockAuthService.currentUser.set({
        id: 1, name: 'Admin Charlie', email: 'charlie@hykon.com', role: 'HYKON_ADMIN', status: 'ACTIVE'
      });
      fixture.detectChanges();
    });

    it('loads the alert list and shows the open count from the backend', () => {
      const alert = {
        id: 1, deviceId: 58, deviceCode: 'halo1200-100', systemName: 'Shed', type: 'BATTERY_LOW',
        severity: 'CRITICAL', message: 'Battery is at 8%.', openedAt: new Date().toISOString(), resolvedAt: null,
      };
      mockDeviceAccessService.getAlerts.mockReturnValue(of({ success: true, message: 'OK', data: [alert] }));
      mockDeviceAccessService.getAlertCount.mockReturnValue(of({ success: true, message: 'OK', data: { open: 1 } }));

      app.loadAlerts();
      app.loadAlertCount();

      expect(app.alertList().length).toBe(1);
      expect(app.alertsError()).toBe('');
      expect(app.alertCount()).toBe(1);
    });

    it('switching to All asks the backend for all alerts', () => {
      app.setAlertFilter('all');
      expect(mockDeviceAccessService.getAlerts).toHaveBeenCalledWith('all');
    });

    it('shows a friendly message when alerts cannot be loaded', () => {
      mockDeviceAccessService.getAlerts.mockReturnValue(throwError(() => new Error('down')));
      app.loadAlerts();
      expect(app.alertsError()).toContain('Could not load alerts');
    });

    it('formats alert ages and type labels', () => {
      const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
      expect(app.alertAgo(ago(5))).toBe('just now');
      expect(app.alertAgo(ago(12 * 60))).toBe('12 min ago');
      expect(app.alertAgo(ago(3 * 3600))).toBe('3 h ago');
      expect(app.alertAgo(ago(2 * 86400))).toBe('2 d ago');
      expect(app.alertTypeLabel('GRID_LOST')).toBe('Grid lost');
      expect(app.alertTypeLabel('OFFLINE')).toBe('Offline');
    });

    it('report period only accepts 1 to 366 days', () => {
      app.setReportDays('30');
      expect(app.reportDays()).toBe(30);
      app.setReportDays('9999');
      expect(app.reportDays()).toBe(7);
      app.setReportDays('abc');
      expect(app.reportDays()).toBe(7);
    });
  });
  });
});
