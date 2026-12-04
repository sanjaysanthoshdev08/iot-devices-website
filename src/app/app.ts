import { Component, signal, computed, effect, untracked, HostListener, ViewChild, ElementRef, AfterViewInit, OnDestroy, Inject, PLATFORM_ID, inject, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { isPlatformBrowser } from '@angular/common';

import { AuthService } from './services/auth.service';
import { PasswordResetService } from './services/password-reset.service';
import { TelemetryHistoryComponent } from './components/telemetry-history/telemetry-history.component';
import { NavMenu } from './components/nav-menu/nav-menu.component';
import { enableSmoothWheel, SmoothWheelHandle } from './utils/smooth-wheel';
import { DeviceTelemetryMonitor } from './services/device-telemetry-monitor.service';
import { DeviceAccessService, DeviceResponse, DeviceAlert } from './services/device-access.service';
import { ManagementService, DirectoryDistributor, IssuedDeviceKey, DeviceActivationCode, ContactEnquiry } from './services/management.service';
import { SystemRecordsService, SystemStatus } from './services/system-records.service';
import { AccountsService, AccountRecord, AccountGroup, AccountUserType, AccountActiveStatus, AccountStatus } from './services/accounts.service';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';

export interface HykonBranch {
  id: string;
  unitName: string;
  place: string;
  state: string;
  address: string;
  phone: string;
  isHeadquarters?: boolean;
  status: string;
}

export interface InfinityParticle {
  normX: number;
  normY: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  colorTier: number;
  isCore: boolean;
}


@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, TelemetryHistoryComponent, NavMenu],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements AfterViewInit, OnDestroy {
  private readonly authService = inject(AuthService);
  readonly telemetry = inject(DeviceTelemetryMonitor);
  readonly deviceAccessService = inject(DeviceAccessService);
  readonly managementService = inject(ManagementService);
  readonly systemRecordsService = inject(SystemRecordsService);
  readonly accountsService = inject(AccountsService);
  private readonly http = inject(HttpClient);

  // In-memory authorization state originating strictly from backend success (never persisted in storage)
  readonly isDashboardAuthorized = signal<boolean>(false);
  readonly dashboardRetryAction = signal<(() => void) | null>(null);

  constructor(
    @Inject(PLATFORM_ID) private platformId: object
  ) {
        // Telemetry exists only within the authorized selected-device view.
    effect((onCleanup) => {
      const user = this.currentUser();
      const device = this.selectedDevice();
      const allowed = isPlatformBrowser(this.platformId)
        && this.isAuthenticated()
        && this.isDashboardAuthorized()
        && this.isDashboardOpen()
        && this.activeDashboardNav() === 'systems'
        && this.isDeviceDetailModalOpen()
        && !this.isDetailLoading()
        && !this.detailError()
        && !!user
        && !!device;

      untracked(() => {
        if (allowed && device) {
          this.telemetry.start(device.id);
        } else {
          this.telemetry.stop();
        }
      });

      onCleanup(() => untracked(() => this.telemetry.stop()));
    });

    // When the Login / Sign Up window opens, put Google's own sign-in button on top of our "Sign in with Google" button.
    effect(() => {
      const open = isPlatformBrowser(this.platformId) && this.isLoginModalOpen();
      if (open) {
        untracked(() => setTimeout(() => this.setupGoogleButton(), 60));
      }
    });

    // Opening the Alerts page loads the list straight away (then it refreshes every 15 seconds, see below).
    effect(() => {
      const open = isPlatformBrowser(this.platformId)
        && this.isAuthenticated()
        && this.isDashboardAuthorized()
        && this.activeDashboardNav() === 'alerts';
      if (open) untracked(() => this.loadAlerts());
    });

    // Refresh the live fleet status every 15 seconds while the Overview or Device page is open.
    effect((onCleanup) => {
      const watching = isPlatformBrowser(this.platformId)
        && this.isAuthenticated()
        && this.isDashboardAuthorized()
        && this.isDashboardOpen()
        && (this.activeDashboardNav() === 'overview' || this.activeDashboardNav() === 'systems' || this.activeDashboardNav() === 'alerts');
      if (!watching) return;
      const timer = setInterval(() => untracked(() => {
        this.loadFleetStatus();
        if (this.activeDashboardNav() === 'alerts') this.loadAlerts();
        if (this.activeDashboardNav() === 'systems') this.systemRecordsService.refreshLiveStatus();
      }), 15000);
      onCleanup(() => clearInterval(timer));
    });

    // Add-device progress: remember that this device was waiting for its first readings,
    // so "Connected, receiving data" can be shown when they arrive.
    effect(() => {
      const status = this.telemetry.connectionStatus();
      untracked(() => {
        if (status === 'NO_DATA') {
          this.waitedForDevice = true;
        } else if (status === 'ONLINE' && this.waitedForDevice) {
          this.deviceJustConnected.set(true);
        }
      });
    });

    // Reuse the existing access gates after server-side access rejection.
    effect(() => {
      const status = this.telemetry.fatalStatus();

      untracked(() => {
        if (!status || !this.isDeviceDetailModalOpen()) return;

        if (status === 404) {
          this.telemetry.stop();
          this.detailRequestId++;
          this.selectedDevice.set(null);
          this.isDetailLoading.set(false);
          this.detailError.set('Device not found or unavailable');
          return;
        }

        const role = this.currentRole();
        this.closeDeviceDetailsModal();
        this.clearDashboardAndGateState();

        if (status === 401 || role === 'HYKON_ADMIN') {
          this.openLoginModal(false);
        } else if (role === 'USER') {
          this.openDeviceGate();
        } else {
          this.openDistributorGate();
        }
      });
    });

    // Reactively observe authentication state.
    // When authentication clears, immediately close protected content/gates, reset state,
    // and invalidate pending requests without accidentally tracking dashboard/form signals.
    effect(() => {
      const isAuth = this.isAuthenticated();
      const user = this.currentUser();
      untracked(() => {
        if (!isAuth || !user) {
          this.handleAuthenticationCleared();
        }
      });
    });
  }
  @ViewChild('aboutCanvas') aboutCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('profileContainerRef') profileContainerRef!: ElementRef<HTMLElement>;
  @ViewChild('infinityCanvasRef') infinityCanvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('infinityContainerRef') infinityContainerRef?: ElementRef<HTMLElement>;

  // Authentication state exposed from AuthService
  readonly isAuthenticated = this.authService.isAuthenticated;
  readonly currentUser = this.authService.currentUser;
  readonly currentRole = computed(() => this.currentUser()?.role || '');
  readonly isDistributorRole = computed(() => this.currentRole() === 'DISTRIBUTOR_ADMIN');
  readonly isCustomerRole = computed(() => this.currentRole() === 'USER');
  readonly isHykonAdminRole = computed(() => this.currentRole() === 'HYKON_ADMIN');
  readonly isBranchAdminRole = computed(() => this.currentRole() === 'BRANCH_ADMIN');
  /** The one overseeing Distributor Admin: sees every distributor and can add new distributors with logins. */
  readonly isOverseerRole = computed(() => this.currentRole() === 'DISTRIBUTOR_ADMIN' && !!this.currentUser()?.allDistributors);

  // Explicit login tracking: only true after explicit user/admin/distributor login.
  // Defaults to false so startup / opening the site always displays Log in / Sign up on the home page.
  readonly isUserLoggedIn = signal<boolean>(false);

  // Navigation request tracking token for cancelling/ignoring outdated async responses
  navigationRequestId = 0;

  // Profile avatar initial letter (uppercase)
  readonly userInitial = computed(() => {
    const user = this.currentUser();
    const name = user?.name || user?.email || 'U';
    return name.trim().charAt(0).toUpperCase();
  });

  // Profile dropdown menu state
  showProfileDropdown = signal<boolean>(false);

  // Navigation links with active state
  navLinks = signal([
    { label: 'Home', active: true },
    { label: 'About', active: false },
    { label: 'Products', active: false },
    { label: 'Features', active: false },
    { label: 'Contact', active: false }
  ]);


  // Navbar visibility
  isNavbarHidden = signal<boolean>(false);

  // Login Modal State
  isLoginModalOpen = signal<boolean>(false);
  loginEmail = signal<string>('');
  loginPassword = signal<string>('');
  loginName = signal<string>('');
  loginConfirmPassword = signal<string>('');
  showPassword = signal<boolean>(false);
  isSignUpMode = signal<boolean>(false);
  // Forgot password page state
  isForgotPasswordOpen = signal<boolean>(false);
  forgotEmail = signal<string>('');
  forgotEmailError = signal<string>('');
  forgotSuccess = signal<string>('');
  // Reset password page state
  isResetPasswordOpen = signal<boolean>(false);
  resetNewPassword = signal<string>('');
  resetConfirmPassword = signal<string>('');
  resetError = signal<string>('');
  resetSuccess = signal<string>('');
  resetCode = signal<string>('');
  isForgotSubmitting = signal<boolean>(false);
  isResetSubmitting = signal<boolean>(false);
  private readonly passwordResetService = inject(PasswordResetService);
  rememberMe = signal<boolean>(false);

  // Validation Error Signals
  emailError = signal<string>('');
  passwordError = signal<string>('');
  nameError = signal<string>('');
  confirmPasswordError = signal<string>('');

  // Authentication request state
  isSubmitting = signal<boolean>(false);
  authError = signal<string>('');
  authSuccess = signal<string>('');

  // Contact Section Form State
  contactFirstName = signal<string>('');
  contactLastName = signal<string>('');
  contactEmail = signal<string>('');
  contactPhone = signal<string>('');
  contactMessage = signal<string>('');
  contactSubmitting = signal<boolean>(false);
  contactSubmitSuccess = signal<string>('');
  contactSubmitError = signal<string>('');
  contactTouched = signal<Record<string, boolean>>({});
  contactSubmitAttempted = signal<boolean>(false);

  /** Validation messages for the enquiry form ('' = field is valid). */
  contactFieldErrors = computed(() => {
    const name = /^[\p{L}][\p{L} .'-]*$/u;
    const first = this.contactFirstName().trim();
    const last = this.contactLastName().trim();
    const email = this.contactEmail().trim();
    const phone = this.contactPhone().trim();
    const message = this.contactMessage().trim();
    const nameError = (v: string, label: string) =>
      !v ? `${label} is required.`
        : v.length < 2 ? `${label} must be at least 2 characters.`
        : v.length > 50 ? `${label} must be 50 characters or fewer.`
        : !name.test(v) ? `${label} can contain letters only.` : '';
    return {
      firstName: nameError(first, 'First name'),
      lastName: nameError(last, 'Last name'),
      email: !email ? 'Email is required.'
        : email.length > 100 ? 'Email must be 100 characters or fewer.'
        : !/^[A-Za-z0-9]+([._%+-][A-Za-z0-9]+)*@[A-Za-z0-9]+(-[A-Za-z0-9]+)*(\.[A-Za-z0-9]+(-[A-Za-z0-9]+)*)*\.[A-Za-z]{2,}$/.test(email)
          ? 'Enter a valid email address, e.g. name@example.com.' : '',
      phone: !phone ? ''
        : !/^[0-9]{10}$/.test(phone) ? 'Enter a valid 10-digit phone number.' : '',
      message: !message ? 'Message is required.'
        : message.length < 10 ? 'Message must be at least 10 characters.'
        : message.length > 1000 ? 'Message must be 1000 characters or fewer.' : ''
    } as Record<string, string>;
  });

  /** Error to show under a field: only after the user left it or tried to send. */
  contactShowError(field: string): string {
    return (this.contactSubmitAttempted() || this.contactTouched()[field])
      ? (this.contactFieldErrors()[field] ?? '') : '';
  }

  touchContactField(field: string) {
    this.contactTouched.update(t => ({ ...t, [field]: true }));
  }

  // ===== DEVICE & DISTRIBUTOR AUTHENTICATION MODAL STATE =====
  isDeviceAuthModalOpen = signal<boolean>(false);
  authDeviceId = signal<string>('');
  authSerialNumber = signal<string>('');
  distributorCode = signal<string>('');
  branchCode = signal<string>('');
  distributorName = signal<string>('');
  branchName = signal<string>('');
  distributorLocation = signal<string>('');
  authErrorMessage = signal<string>('');
  authSuccessMessage = signal<string>('');
  isAuthVerifying = signal<boolean>(false);
  selectedFeatureBox = signal<string>('');

  // ===== CUSTOMER ACCESS & DIRECTORY SIGNALS (Issues 2 & 5) =====
  newCustomerEmail = signal<string>('');
  customerActionError = signal<string>('');
  customerActionSuccess = signal<string>('');
  isCustomerActionSubmitting = signal<boolean>(false);

  distributorDirectory = signal<DirectoryDistributor[]>([]);
  isDirectoryLoading = signal<boolean>(false);
  directoryError = signal<string>('');

  // ===== DASHBOARD MODAL / PAGE STATE =====
  isDashboardOpen = signal<boolean>(false);
  activeDashboardDevice = signal<string>('No device selected');
  activeDashboardConnection = signal<string>('Not connected');
  activeDashboardDataSource = signal<string>('Not available');
  deviceDropdownOpen = signal<boolean>(false);
  connectionDropdownOpen = signal<boolean>(false);
  dataSourceDropdownOpen = signal<boolean>(false);
  dashboardToast = signal<string>('');
  aiQuestion = signal<string>('');
  aiResponse = signal<string>('');
  activeSidebarTab = signal<string>('dashboard');
  activeDashboardNav = signal<'overview' | 'systems' | 'accounts' | 'alerts'>('overview');
  dashboardSampleDataActive = signal<boolean>(false);
  dashboardClock = signal<string>('12:00:00');
  private clockInterval: any = null;
  private toastTimer: any = null;

  // ===== Testimonials & CTA Section State =====
  activeTestimonialIndex = signal<number>(2);
  readonly testimonialDots = [0, 1, 2, 3, 4, 5];

  readonly testimonials = signal([
    {
      id: 0,
      quote: "The combination of connected devices and a clear monitoring dashboard offers a smarter approach to understanding inverter operation. Essential information becomes easier to access and interpret.",
      userName: "IoT System User",
      userRole: "Connected Power Monitoring",
      userImage: "assets/user3.jpg"
    },
    {
      id: 1,
      quote: "HYKON's intelligent monitoring interface makes it easier to understand my inverter's performance. I can check important system parameters in one place and stay informed about my power backup system.",
      userName: "Residential User",
      userRole: "Home Power Backup",
      userImage: "assets/user1.jpg"
    },
    {
      id: 2,
      quote: "Having key inverter readings available through a single dashboard provides a clearer view of system status. It helps make power monitoring more convenient and organized.",
      userName: "Business User",
      userRole: "Commercial Power Management",
      userImage: "assets/user2.jpg"
    },
    {
      id: 3,
      quote: "The combination of connected devices and a clear monitoring dashboard offers a smarter approach to understanding inverter operation. Essential information becomes easier to access and interpret.",
      userName: "IoT System User",
      userRole: "Connected Power Monitoring",
      userImage: "assets/user3.jpg"
    },
    {
      id: 4,
      quote: "HYKON's intelligent monitoring interface makes it easier to understand my inverter's performance. I can check important system parameters in one place and stay informed about my power backup system.",
      userName: "Residential User",
      userRole: "Home Power Backup",
      userImage: "assets/user4.jpg"
    },
    {
      id: 5,
      quote: "Having key inverter readings available through a single dashboard provides a clearer view of system status. It helps make power monitoring more convenient and organized.",
      userName: "Business User",
      userRole: "Commercial Power Management",
      userImage: "assets/user5.jpg"
    }
  ]);

  readonly visibleTestimonials = computed(() => {
    const list = this.testimonials();
    const active = this.activeTestimonialIndex();
    const len = list.length;
    const leftIdx = (active - 1 + len) % len;
    const centerIdx = active;
    const rightIdx = (active + 1) % len;
    return [list[leftIdx], list[centerIdx], list[rightIdx]];
  });

  prevTestimonial() {
    this.activeTestimonialIndex.update(idx => (idx > 0 ? idx - 1 : 5));
  }

  nextTestimonial() {
    this.activeTestimonialIndex.update(idx => (idx < 5 ? idx + 1 : 0));
  }

  setTestimonialIndex(index: number) {
    this.activeTestimonialIndex.set(index);
  }

  // ===== ROLE-AWARE ENTRY & GATE METHODS =====
  handleFeatureEntry(boxName?: string) {
    if (boxName) {
      this.selectedFeatureBox.set(boxName);
    }
    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');

    // 1. Unauthenticated: open the existing Login form
    if (!this.isAuthenticated()) {
      this.openLoginModal(false);
      return;
    }

    const role = this.currentRole();

    // 2. USER: already verified in this login? Go straight in. Otherwise (the server answers 403)
    //    openDashboard shows the Device ID / Serial Number gate. Logging out clears the verification.
    if (role === 'USER') {
      this.openDashboard('systems');
      return;
    }

    // 3/4. HYKON_ADMIN, DISTRIBUTOR_ADMIN (oversees every distributor and branch) and
    // BRANCH_ADMIN: bypass verification and open Overview
    if (role === 'HYKON_ADMIN' || role === 'DISTRIBUTOR_ADMIN' || role === 'BRANCH_ADMIN') {
      this.openDashboard('overview');
      this.setDashboardNav('overview');
      return;
    }

    // 5. Unknown roles: deny dashboard entry
    this.showDashboardToast('Access denied: Unauthorized role.');
  }

  onExploreDashboard() {
    this.handleFeatureEntry();
  }

  openDeviceAuthModal(boxName?: string) {
    this.handleFeatureEntry(boxName);
  }

  openDeviceGate() {
    this.navigationRequestId++;
    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');
    this.isDeviceAuthModalOpen.set(true);
    if (isPlatformBrowser(this.platformId)) {
      if (this.normalizePath(window.location.pathname) !== '/device-login') {
        window.history.pushState({ page: 'device-login' }, '', '/device-login');
      }
    }
  }

  openDistributorGate() {
    this.navigationRequestId++;
    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');
    this.isDeviceAuthModalOpen.set(true);
    if (isPlatformBrowser(this.platformId)) {
      if (this.normalizePath(window.location.pathname) !== '/device-login') {
        window.history.pushState({ page: 'device-login' }, '', '/device-login');
      }
    }
  }

  closeDeviceAuthModal() {
    this.navigationRequestId++;
    this.isDeviceAuthModalOpen.set(false);
    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');
    this.isAuthVerifying.set(false);
    if (isPlatformBrowser(this.platformId)) {
      if (this.normalizePath(window.location.pathname) === '/device-login') {
        window.history.pushState({ page: 'home' }, '', '/');
      }
    }
  }

  fillDemoCredentials(deviceIndex: number = 1) {
    this.authDeviceId.set(`halo1200-${deviceIndex}`);
    // Serial format: YYMM + 5-digit running number (e.g. 261100001)
    const num = String(deviceIndex).padStart(5, '0');
    this.authSerialNumber.set(`2611${num}`);
    this.authErrorMessage.set('');
  }

  verifyDeviceCredentials() {
    if (this.isAuthVerifying()) return;

    const rawDevice = this.authDeviceId().trim();
    const rawSerial = this.authSerialNumber().trim();

    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');

    if (!rawDevice && !rawSerial) {
      this.authErrorMessage.set('Please enter both Device ID and Serial Number.');
      return;
    }
    if (!rawDevice) {
      this.authErrorMessage.set('Please enter the Device ID.');
      return;
    }
    if (!rawSerial) {
      this.authErrorMessage.set('Please enter the Serial Number.');
      return;
    }
    if (rawDevice.length > 100) {
      this.authErrorMessage.set('Device ID must not exceed 100 characters.');
      return;
    }
    if (rawSerial.length > 150) {
      this.authErrorMessage.set('Serial number must not exceed 150 characters.');
      return;
    }

    const currentReq = ++this.navigationRequestId;
    this.isAuthVerifying.set(true);

    this.deviceAccessService.verifyDevice({
      deviceCode: rawDevice,
      serialNumber: rawSerial
    }).subscribe({
      next: (res) => {
        if (currentReq !== this.navigationRequestId || !this.isAuthenticated() || !this.isDeviceAuthModalOpen()) {
          return;
        }

        this.isAuthVerifying.set(false);
        this.isUserLoggedIn.set(true);
        this.isDashboardAuthorized.set(true);

        // verifyDevice returns a single DeviceResponse; totalElements not available here.
        // totalElements will be populated when the Systems list first loads.
        const dev = res.data;
        const deviceLabel = dev?.systemName || dev?.model || dev?.deviceCode || rawDevice;

        this.isDeviceAuthModalOpen.set(false);
        this.renderDashboard('systems', deviceLabel);
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.navigationRequestId) return;
        this.isAuthVerifying.set(false);

        if (err.status === 429) {
          this.authErrorMessage.set('Too many verification attempts. Temporary lockout in effect. Please try again later.');
        } else {
          const body = err?.error;
          const msg = body?.message || body?.errors?.deviceCode || body?.errors?.serialNumber || 'Device verification failed. Please check credentials and try again.';
          this.authErrorMessage.set(msg);
        }
      }
    });
  }

  verifyDistributorCredentials() {
    if (this.isAuthVerifying()) return;

    const distName = (this.distributorName() || this.distributorCode()).trim();
    const bName = (this.branchName() || this.branchCode()).trim();
    const loc = this.distributorLocation().trim();

    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');

    if (!distName && !bName && !loc) {
      this.authErrorMessage.set('Please enter Distributor Name, Branch Name, and Location.');
      return;
    }
    if (!distName) {
      this.authErrorMessage.set('Please enter Distributor Name.');
      return;
    }
    if (!bName) {
      this.authErrorMessage.set('Please enter Branch Name.');
      return;
    }
    if (!loc) {
      this.authErrorMessage.set('Please enter Location.');
      return;
    }
    if (distName.length > 150) {
      this.authErrorMessage.set('Distributor name must not exceed 150 characters.');
      return;
    }
    if (bName.length > 150) {
      this.authErrorMessage.set('Branch name must not exceed 150 characters.');
      return;
    }
    if (loc.length > 150) {
      this.authErrorMessage.set('Location must not exceed 150 characters.');
      return;
    }

    const currentReq = ++this.navigationRequestId;
    this.isAuthVerifying.set(true);

    this.deviceAccessService.verifyDistributor({
      distributorName: distName,
      branchName: bName,
      location: loc,
      distributorCode: distName,
      branchCode: bName
    }).subscribe({
      next: () => {
        if (currentReq !== this.navigationRequestId || !this.isAuthenticated() || !this.isDeviceAuthModalOpen()) {
          return;
        }

        this.isAuthVerifying.set(false);
        this.isUserLoggedIn.set(true);
        this.isDashboardAuthorized.set(true);
        this.isDeviceAuthModalOpen.set(false);

        // Issue 4: Immediately load real device count without requiring a visit to Systems
        this.loadOverviewDevices();

        this.renderDashboard('overview');
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.navigationRequestId) return;
        this.isAuthVerifying.set(false);

        if (err.status === 429) {
          this.authErrorMessage.set('Too many verification attempts. Temporary lockout in effect. Please try again later.');
        } else {
          const body = err?.error;
          const msg = body?.message || body?.errors?.distributorName || body?.errors?.branchName || body?.errors?.location || body?.errors?.distributorCode || body?.errors?.branchCode || 'Distributor verification failed. Please check credentials and try again.';
          this.authErrorMessage.set(msg);
        }
      }
    });
  }

  loadOverviewDevices() {
    this.loadFleetStatus();
    this.systemRecordsService.isOverviewLoading.set(true);
    this.systemRecordsService.isOverviewError.set('');
    this.deviceAccessService.listDevices(0, 1).subscribe({
      next: (res) => {
        const total = res.data?.totalElements ?? 0;
        this.systemRecordsService.setOverviewCount(total);
      },
      error: (err: HttpErrorResponse) => {
        this.systemRecordsService.setOverviewError(this.extractErrorMessage(err, 'Unable to load registered device count.'));
      }
    });
  }

  retryLoadOverviewDevices() {
    this.loadOverviewDevices();
  }

  /** Live fleet status (Online / Warning / Offline / No data) shown on the Overview and Device pages. */
  readonly fleetStatus = this.systemRecordsService.fleetStatus;

  // ---- Alerts (battery low, grid lost, offline) ----
  readonly alertCount = signal<number | null>(null);
  readonly alertList = signal<DeviceAlert[]>([]);
  readonly alertFilter = signal<'open' | 'all'>('open');
  readonly isAlertsLoading = signal(false);
  readonly alertsError = signal('');

  loadAlertCount() {
    if (!this.isAuthenticated()) return;
    this.deviceAccessService.getAlertCount().subscribe({
      next: (res) => { if (typeof res?.data?.open === 'number') this.alertCount.set(res.data.open); },
      error: () => { /* keep the last number; the next refresh tries again */ }
    });
  }

  loadAlerts() {
    if (!this.isAuthenticated()) return;
    this.isAlertsLoading.set(true);
    this.deviceAccessService.getAlerts(this.alertFilter()).subscribe({
      next: (res) => {
        this.isAlertsLoading.set(false);
        this.alertsError.set('');
        this.alertList.set(res?.data ?? []);
      },
      error: () => {
        this.isAlertsLoading.set(false);
        this.alertsError.set('Could not load alerts. It will try again shortly.');
      }
    });
  }

  setAlertFilter(filter: 'open' | 'all') {
    this.alertFilter.set(filter);
    this.loadAlerts();
  }

  readonly reportDays = signal(7);
  readonly isReportBusy = signal(false);
  readonly reportError = signal<string | null>(null);

  setReportDays(value: string): void {
    const n = Number(value);
    this.reportDays.set(Number.isFinite(n) && n > 0 && n <= 366 ? n : 7);
  }

  /** Download the selected system's readings as a CSV file (opens in Excel / Google Sheets). */
  downloadReport(): void {
    const dev = this.selectedDevice();
    if (!dev || this.isReportBusy()) return;
    this.isReportBusy.set(true);
    this.reportError.set(null);
    this.deviceAccessService.downloadReadingsCsv(dev.id, this.reportDays()).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `hykon-${dev.deviceCode}-last-${this.reportDays()}-days.csv`;
        a.click();
        URL.revokeObjectURL(url);
        this.isReportBusy.set(false);
      },
      error: () => {
        this.reportError.set('Could not download the report. Please try again.');
        this.isReportBusy.set(false);
      },
    });
  }

  /** "12 min ago" style text for an alert time. */
  alertAgo(iso: string): string {
    const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 60) return 'just now';
    if (sec < 3600) return Math.floor(sec / 60) + ' min ago';
    if (sec < 86400) return Math.floor(sec / 3600) + ' h ago';
    return Math.floor(sec / 86400) + ' d ago';
  }

  alertTypeLabel(type: DeviceAlert['type']): string {
    return type === 'BATTERY_LOW' ? 'Battery low' : type === 'GRID_LOST' ? 'Grid lost' : 'Offline';
  }

  loadFleetStatus() {
    if (!this.isAuthenticated()) return;
    this.loadAlertCount();
    this.deviceAccessService.getStatusSummary().subscribe({
      next: (res) => {
        if (res?.data) this.systemRecordsService.fleetStatus.set(res.data);
      },
      error: () => {
        // keep the previous numbers (or "—"); the next refresh tries again
      }
    });
  }

  loadDistributorDirectory() {
    const role = this.currentRole();
    if (role !== 'HYKON_ADMIN' && role !== 'DISTRIBUTOR_ADMIN') return;
    if (role === 'HYKON_ADMIN') this.loadEnquiries();
    this.isDirectoryLoading.set(true);
    this.directoryError.set('');
    const directory$ = role === 'HYKON_ADMIN'
      ? this.managementService.getDistributorDirectory()
      : this.managementService.getDistributorDirectoryForViewer();
    directory$.subscribe({
      next: (res) => {
        this.isDirectoryLoading.set(false);
        this.distributorDirectory.set(res.data || []);
      },
      error: (err: HttpErrorResponse) => {
        this.isDirectoryLoading.set(false);
        this.directoryError.set(this.extractErrorMessage(err, 'Failed to load distributor directory.'));
      }
    });
  }

  /** Accounts table filter: text typed or picked in the distributor search box. */
  distributorFilter = signal('');

  /** Directory rows whose name, code, district or email STARTS with the typed text ("t" → Thrissur, Trivandrum). */
  filteredDistributorDirectory(): DirectoryDistributor[] {
    const q = this.distributorFilter().trim().toLowerCase();
    const all = this.distributorDirectory();
    if (!q) return all;
    return all.filter(d =>
      [d.name, d.distributorCode, d.district, d.administrator?.email]
        .some(v => (v ?? '').toLowerCase().startsWith(q)));
  }

  /** Number of devices registered under a distributor (all its branches). */
  distributorDeviceCount(dist: { branches?: Array<{ devices?: unknown[] }> }): number {
    return (dist.branches ?? []).reduce((n, b) => n + (b.devices?.length ?? 0), 0);
  }

  authorizeCustomerForSelectedDevice() {
    const dev = this.selectedDevice();
    if (!dev) return;
    const email = this.newCustomerEmail().trim().toLowerCase();
    this.customerActionError.set('');
    this.customerActionSuccess.set('');

    if (!email) {
      this.customerActionError.set('Please enter a customer email address.');
      return;
    }
    if (!email.includes('@')) {
      this.customerActionError.set('Please enter a valid email address.');
      return;
    }
    if (dev.customerEmails && dev.customerEmails.length >= 3) {
      this.customerActionError.set('Maximum of 3 authorized customers reached for this device.');
      return;
    }

    this.isCustomerActionSubmitting.set(true);
    this.managementService.authorizeDeviceCustomer(dev.id, email).subscribe({
      next: (res) => {
        this.isCustomerActionSubmitting.set(false);
        this.newCustomerEmail.set('');
        this.customerActionSuccess.set(`Customer ${email} authorized successfully.`);
        this.selectedDevice.set(res.data);
        this.loadSystems(this.currentPage());
      },
      error: (err: HttpErrorResponse) => {
        this.isCustomerActionSubmitting.set(false);
        this.customerActionError.set(this.extractErrorMessage(err, 'Failed to authorize customer.'));
      }
    });
  }

  // ---- Manage device: edit details, activate/deactivate, delete (administrators) ----
  isEditingDevice = signal(false);
  deviceEditName = signal('');
  deviceEditModel = signal('');
  deviceManageError = signal('');
  deviceManageSuccess = signal('');
  isDeviceManageSubmitting = signal(false);

  beginDeviceEdit() {
    const dev = this.selectedDevice();
    if (!dev) return;
    this.deviceEditName.set(dev.systemName ?? '');
    this.deviceEditModel.set(dev.model ?? '');
    this.deviceManageError.set('');
    this.deviceManageSuccess.set('');
    this.isEditingDevice.set(true);
  }

  cancelDeviceEdit() {
    this.isEditingDevice.set(false);
  }

  saveDeviceEdit() {
    const dev = this.selectedDevice();
    if (!dev || this.isDeviceManageSubmitting()) return;
    const name = this.deviceEditName().trim();
    if (!name) {
      this.deviceManageError.set('System name is required.');
      return;
    }
    this.deviceManageError.set('');
    this.isDeviceManageSubmitting.set(true);
    this.managementService.updateDeviceDetails(dev.id, {
      systemName: name,
      model: this.deviceEditModel().trim() || null
    }).subscribe({
      next: (res) => {
        this.isDeviceManageSubmitting.set(false);
        this.isEditingDevice.set(false);
        this.deviceManageSuccess.set('Device details saved.');
        this.selectedDevice.set(res.data);
        this.loadSystems(this.currentPage());
      },
      error: (err: HttpErrorResponse) => {
        this.isDeviceManageSubmitting.set(false);
        this.deviceManageError.set(this.extractErrorMessage(err, 'Could not save the device.'));
      }
    });
  }

  toggleDeviceStatus() {
    const dev = this.selectedDevice();
    if (!dev || this.isDeviceManageSubmitting()) return;
    const turnOff = dev.status !== 'INACTIVE';
    const question = turnOff
      ? 'Deactivate this device? It will stop accepting readings until it is activated again.'
      : 'Activate this device again?';
    if (!window.confirm(question)) return;
    this.deviceManageError.set('');
    this.deviceManageSuccess.set('');
    this.isDeviceManageSubmitting.set(true);
    this.managementService.setDeviceStatus(dev.id, turnOff ? 'INACTIVE' : 'ACTIVE').subscribe({
      next: (res) => {
        this.isDeviceManageSubmitting.set(false);
        this.deviceManageSuccess.set(turnOff ? 'Device deactivated.' : 'Device activated.');
        this.selectedDevice.set(res.data);
        this.loadSystems(this.currentPage());
      },
      error: (err: HttpErrorResponse) => {
        this.isDeviceManageSubmitting.set(false);
        this.deviceManageError.set(this.extractErrorMessage(err, 'Could not change the device status.'));
      }
    });
  }

  deleteSelectedDevice() {
    const dev = this.selectedDevice();
    if (!dev || this.isDeviceManageSubmitting()) return;
    if (!window.confirm(
      'Permanently delete this device with all its readings, keys and customer access? This cannot be undone.')) {
      return;
    }
    this.deviceManageError.set('');
    this.isDeviceManageSubmitting.set(true);
    this.managementService.deleteDevice(dev.id).subscribe({
      next: () => {
        this.isDeviceManageSubmitting.set(false);
        this.closeDeviceDetailsModal();
        this.loadSystems(this.currentPage());
      },
      error: (err: HttpErrorResponse) => {
        this.isDeviceManageSubmitting.set(false);
        this.deviceManageError.set(this.extractErrorMessage(err, 'Could not delete the device.'));
      }
    });
  }

  private resetDeviceManage() {
    this.isEditingDevice.set(false);
    this.deviceManageError.set('');
    this.deviceManageSuccess.set('');
  }

  // ---- Manage distributor and its branches (HYKON administrator, Accounts page) ----
  manageDistributor = signal<DirectoryDistributor | null>(null);
  manageDistName = signal('');
  manageDistState = signal('');
  manageDistDistrict = signal('');
  editingBranchId = signal<number | null>(null);
  branchEditName = signal('');
  branchEditLocation = signal('');
  branchEditAddress = signal('');
  branchEditPincode = signal('');
  manageError = signal('');
  manageSuccess = signal('');
  isManageSubmitting = signal(false);

  openManageDistributor(dist: DirectoryDistributor) {
    this.manageDistributor.set(dist);
    this.manageDistName.set(dist.name);
    this.manageDistState.set(dist.state ?? '');
    this.manageDistDistrict.set(dist.district ?? '');
    this.editingBranchId.set(null);
    this.manageError.set('');
    this.manageSuccess.set('');
  }

  closeManageDistributor() {
    this.manageDistributor.set(null);
    this.editingBranchId.set(null);
  }

  /** After any change, refresh the table and the open window from the server's copy. */
  private refreshManagedDistributor() {
    const open = this.manageDistributor();
    this.managementService.getDistributorDirectory().subscribe({
      next: (res) => {
        const list = res.data || [];
        this.distributorDirectory.set(list);
        if (open) {
          const fresh = list.find(d => d.id === open.id) ?? null;
          this.manageDistributor.set(fresh);
        }
      },
      error: () => { /* the table keeps its previous rows; the message above already told the result */ }
    });
  }

  saveManagedDistributor() {
    const dist = this.manageDistributor();
    if (!dist || this.isManageSubmitting()) return;
    if (!this.manageDistName().trim()) {
      this.manageError.set('Distributor name is required.');
      return;
    }
    this.manageError.set('');
    this.manageSuccess.set('');
    this.isManageSubmitting.set(true);
    this.managementService.updateDistributor(dist.id, {
      name: this.manageDistName().trim(),
      state: this.manageDistState().trim() || null,
      district: this.manageDistDistrict().trim() || null
    }).subscribe({
      next: () => {
        this.isManageSubmitting.set(false);
        this.manageSuccess.set('Distributor saved.');
        this.refreshManagedDistributor();
      },
      error: (err: HttpErrorResponse) => {
        this.isManageSubmitting.set(false);
        this.manageError.set(this.extractErrorMessage(err, 'Could not save the distributor.'));
      }
    });
  }

  deleteManagedDistributor() {
    const dist = this.manageDistributor();
    if (!dist || this.isManageSubmitting()) return;
    if (!window.confirm(`Delete distributor "${dist.name}" (${dist.distributorCode})? This cannot be undone.`)) return;
    this.manageError.set('');
    this.isManageSubmitting.set(true);
    this.managementService.deleteDistributor(dist.id).subscribe({
      next: (res) => {
        this.isManageSubmitting.set(false);
        this.closeManageDistributor();
        this.loadDistributorDirectory();
        this.manageSuccess.set(res.data?.message ?? 'Distributor deleted.');
      },
      error: (err: HttpErrorResponse) => {
        this.isManageSubmitting.set(false);
        this.manageError.set(this.extractErrorMessage(err, 'Could not delete the distributor.'));
      }
    });
  }

  startEditBranch(branch: { id: number; name: string; location: string; pincode?: string | null }) {
    this.editingBranchId.set(branch.id);
    this.branchEditName.set(branch.name);
    this.branchEditLocation.set(branch.location);
    this.branchEditAddress.set('');
    this.branchEditPincode.set(branch.pincode ?? '');
    this.manageError.set('');
    this.manageSuccess.set('');
  }

  cancelEditBranch() {
    this.editingBranchId.set(null);
  }

  saveManagedBranch() {
    const id = this.editingBranchId();
    if (id === null || this.isManageSubmitting()) return;
    const name = this.branchEditName().trim();
    const location = this.branchEditLocation().trim();
    const pin = this.branchEditPincode().trim();
    if (!name || !location) {
      this.manageError.set('Branch name and location are required.');
      return;
    }
    if (pin && !/^[0-9]{6}$/.test(pin)) {
      this.manageError.set('PIN code must be exactly 6 digits.');
      return;
    }
    this.manageError.set('');
    this.manageSuccess.set('');
    this.isManageSubmitting.set(true);
    this.managementService.updateBranch(id, {
      name, location, address: this.branchEditAddress().trim() || null, pincode: pin || null
    }).subscribe({
      next: () => {
        this.isManageSubmitting.set(false);
        this.editingBranchId.set(null);
        this.manageSuccess.set('Branch saved.');
        this.refreshManagedDistributor();
      },
      error: (err: HttpErrorResponse) => {
        this.isManageSubmitting.set(false);
        this.manageError.set(this.extractErrorMessage(err, 'Could not save the branch.'));
      }
    });
  }

  deleteManagedBranch(branch: { id: number; name: string; branchCode: string }) {
    if (this.isManageSubmitting()) return;
    if (!window.confirm(`Delete branch "${branch.name}" (${branch.branchCode})? This cannot be undone.`)) return;
    this.manageError.set('');
    this.manageSuccess.set('');
    this.isManageSubmitting.set(true);
    this.managementService.deleteBranch(branch.id).subscribe({
      next: (res) => {
        this.isManageSubmitting.set(false);
        this.manageSuccess.set(res.data?.message ?? 'Branch deleted.');
        this.refreshManagedDistributor();
      },
      error: (err: HttpErrorResponse) => {
        this.isManageSubmitting.set(false);
        this.manageError.set(this.extractErrorMessage(err, 'Could not delete the branch.'));
      }
    });
  }

  /** Switch a distributor or branch ACTIVE / INACTIVE. Nothing is deleted; customers cannot claim devices of an inactive one. */
  toggleManagedStatus(kind: 'distributor' | 'branch', record: { id: number; name: string; status: string }) {
    if (this.isManageSubmitting()) return;
    const next: 'ACTIVE' | 'INACTIVE' = record.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    if (next === 'INACTIVE' && !window.confirm(
      `Deactivate ${kind} "${record.name}"? Nothing is deleted. You can activate it again at any time.`)) return;
    this.manageError.set('');
    this.manageSuccess.set('');
    this.isManageSubmitting.set(true);
    const call = kind === 'distributor'
      ? this.managementService.setDistributorStatus(record.id, next)
      : this.managementService.setBranchStatus(record.id, next);
    call.subscribe({
      next: () => {
        this.isManageSubmitting.set(false);
        this.manageSuccess.set(`${kind === 'distributor' ? 'Distributor' : 'Branch'} is now ${next === 'ACTIVE' ? 'active' : 'inactive'}.`);
        this.refreshManagedDistributor();
      },
      error: (err: HttpErrorResponse) => {
        this.isManageSubmitting.set(false);
        this.manageError.set(this.extractErrorMessage(err, `Could not change the ${kind} status.`));
      }
    });
  }

  // ---- Add-device progress messages (shown on the device page while the device connects) ----
  private waitedForDevice = false;
  readonly deviceJustConnected = signal(false);

  /** Steps shown while a new device has no readings yet, and once its first readings arrive. */
  connectionProgress = computed<{ label: string; state: 'done' | 'active' | 'todo' }[] | null>(() => {
    if (this.deviceJustConnected()) {
      return [
        { label: 'Device found', state: 'done' },
        { label: 'Added to your account', state: 'done' },
        { label: 'Device connected', state: 'done' },
        { label: 'Connected, receiving data', state: 'done' }
      ];
    }
    if (this.telemetry.connectionStatus() === 'NO_DATA') {
      return [
        { label: 'Device found', state: 'done' },
        { label: 'Added to your account', state: 'done' },
        { label: 'Waiting for your device to connect…', state: 'active' },
        { label: 'Connected, receiving data', state: 'todo' }
      ];
    }
    return null;
  });

  private resetConnectionProgress() {
    this.waitedForDevice = false;
    this.deviceJustConnected.set(false);
  }

  // ---- Device connection: issue device key / create activation code (administrators) ----
  deviceKeyResult = signal<IssuedDeviceKey | null>(null);
  activationCodeResult = signal<{ deviceId: number | string; code: DeviceActivationCode } | null>(null);
  connectionActionError = signal('');
  connectionCopyMessage = signal('');
  isConnectionActionSubmitting = signal(false);

  /** Results are shown only for the device that is open, never for another one. */
  visibleDeviceKey = computed(() => {
    const r = this.deviceKeyResult();
    const d = this.selectedDevice();
    return r && d && String(r.deviceId) === String(d.id) ? r : null;
  });
  visibleActivationCode = computed(() => {
    const r = this.activationCodeResult();
    const d = this.selectedDevice();
    return r && d && String(r.deviceId) === String(d.id) ? r.code : null;
  });

  private clearConnectionResults() {
    this.deviceKeyResult.set(null);
    this.activationCodeResult.set(null);
    this.connectionActionError.set('');
    this.connectionCopyMessage.set('');
  }

  issueDeviceKey() {
    const dev = this.selectedDevice();
    if (!dev || this.isConnectionActionSubmitting()) return;
    if (!window.confirm('Issue a new device key? The key now in the device stops working, so the device must be updated.')) {
      return;
    }
    this.clearConnectionResults();
    this.isConnectionActionSubmitting.set(true);
    this.managementService.issueDeviceKey(dev.id).subscribe({
      next: (res) => {
        this.isConnectionActionSubmitting.set(false);
        this.deviceKeyResult.set(res.data);
      },
      error: (err: HttpErrorResponse) => {
        this.isConnectionActionSubmitting.set(false);
        this.connectionActionError.set(this.extractErrorMessage(err, 'Could not issue the device key.'));
      }
    });
  }

  createActivationCode() {
    const dev = this.selectedDevice();
    if (!dev || this.isConnectionActionSubmitting()) return;
    this.clearConnectionResults();
    this.isConnectionActionSubmitting.set(true);
    this.managementService.createActivationCode(dev.id).subscribe({
      next: (res) => {
        this.isConnectionActionSubmitting.set(false);
        this.activationCodeResult.set({ deviceId: dev.id, code: res.data });
      },
      error: (err: HttpErrorResponse) => {
        this.isConnectionActionSubmitting.set(false);
        this.connectionActionError.set(this.extractErrorMessage(err, 'Could not create the activation code.'));
      }
    });
  }

  copyConnectionText(text: string) {
    const done = () => this.connectionCopyMessage.set('Copied');
    const failed = () => this.connectionCopyMessage.set('Copy failed. Select the text and copy it manually.');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, failed);
      } else {
        failed();
      }
    } catch {
      failed();
    }
  }

  removeCustomerFromSelectedDevice(customerUserId: number | string) {
    const dev = this.selectedDevice();
    if (!dev) return;
    this.customerActionError.set('');
    this.customerActionSuccess.set('');
    this.isCustomerActionSubmitting.set(true);
    this.managementService.removeDeviceCustomer(dev.id, customerUserId).subscribe({
      next: (res) => {
        this.isCustomerActionSubmitting.set(false);
        this.customerActionSuccess.set('Customer access removed successfully.');
        this.selectedDevice.set(res.data);
        this.loadSystems(this.currentPage());
      },
      error: (err: HttpErrorResponse) => {
        this.isCustomerActionSubmitting.set(false);
        this.customerActionError.set(this.extractErrorMessage(err, 'Failed to remove customer access.'));
      }
    });
  }

  handleAuthenticationCleared() {
    this.isUserLoggedIn.set(false);
    this.clearDashboardAndGateState();
  }

  clearDashboardAndGateState() {
    this.telemetry.stop();
    this.navigationRequestId++;
    this.systemsRequestId++;
    this.detailRequestId++;
    this.managementRequestId++;
    this.isDashboardAuthorized.set(false);
    this.isDashboardOpen.set(false);
    this.isDeviceAuthModalOpen.set(false);
    this.isDeviceDetailModalOpen.set(false);
    this.isAddSystemModalOpen.set(false);
    this.isPurchaseModalOpen.set(false);
    this.isCreateDistAdminModalOpen.set(false);
    this.isCreateDistributorModalOpen.set(false);
    this.selectedDevice.set(null);
    this.detailError.set(null);
    this.isDetailLoading.set(false);
    this.systemRecordsService.clear();
    this.tableSearchQuery.set('');
    this.headerSearchQuery.set('');
    this.deviceDropdownOpen.set(false);
    this.connectionDropdownOpen.set(false);
    this.dataSourceDropdownOpen.set(false);
    this.isStatusDropdownOpen.set(false);
    this.isSystemsSidebarOpen.set(false);
    this.authDeviceId.set('');
    this.authSerialNumber.set('');
    this.distributorCode.set('');
    this.branchCode.set('');
    this.distributorName.set('');
    this.branchName.set('');
    this.distributorLocation.set('');
    this.authErrorMessage.set('');
    this.authSuccessMessage.set('');
    this.isAuthVerifying.set(false);
    this.dashboardRetryAction.set(null);

    // Issue 6: Clear login/signup form state and validation errors
    this.loginEmail.set('');
    this.loginPassword.set('');
    this.loginName.set('');
    this.loginConfirmPassword.set('');
    this.authError.set('');
    this.authSuccess.set('');
    this.emailError.set('');
    this.passwordError.set('');
    this.nameError.set('');
    this.confirmPasswordError.set('');

    // Customer action & directory state
    this.newCustomerEmail.set('');
    this.customerActionError.set('');
    this.customerActionSuccess.set('');
    this.directoryError.set('');
    this.distributorDirectory.set([]);

    // Clear sensitive registration/provisioning form states
    this.distAdminPassword.set('');
    this.distAdminConfirmPassword.set('');
    this.newSystemError.set('');
    this.purchaseError.set('');
    this.distAdminError.set('');
    this.distError.set('');

    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
  }

  // ===== NAVIGATION PERMISSION & URL ROUTING =====
  canAccessTab(tab: 'overview' | 'systems' | 'accounts' | 'alerts'): boolean {
    const role = this.currentRole();
    switch (role) {
      case 'USER':
        return tab === 'systems' || tab === 'alerts';
      case 'DISTRIBUTOR_ADMIN':
        return tab === 'overview' || tab === 'systems' || tab === 'accounts' || tab === 'alerts';
      case 'BRANCH_ADMIN':
        return tab === 'overview' || tab === 'systems' || tab === 'alerts';
      case 'HYKON_ADMIN':
        return tab === 'overview' || tab === 'systems' || tab === 'accounts' || tab === 'alerts';
      default:
        return false;
    }
  }

  normalizePath(pathname: string): string {
    if (!pathname) return '/';
    const clean = pathname.split('?')[0].split('#')[0].trim();
    const noTrailing = clean.replace(/\/+$/, '');
    return noTrailing === '' ? '/' : noTrailing;
  }

  handleUrlRouting(pathname: string) {
    const path = this.normalizePath(pathname);

    if (path === '/dashboard' || path === '/systems') {
      this.openDashboard(path === '/systems' ? 'systems' : 'overview');
      return;
    }

    if (path === '/device-login') {
      if (!this.isAuthenticated()) {
        this.clearDashboardAndGateState();
        this.openLoginModal(false);
        if (isPlatformBrowser(this.platformId)) {
          window.history.replaceState({ page: 'home' }, '', '/');
        }
        return;
      }
      const role = this.currentRole();
      if (role === 'USER') {
        this.openDashboard('systems'); // already verified in this login: straight in, else the gate shows
      } else if (role === 'DISTRIBUTOR_ADMIN') {
        this.openDistributorGate();
      } else if (role === 'HYKON_ADMIN' || role === 'BRANCH_ADMIN') {
        this.openDashboard('overview');
      } else {
        this.closeDeviceAuthModal();
        this.showDashboardToast('Access denied: Unauthorized role.');
        if (isPlatformBrowser(this.platformId)) {
          window.history.replaceState({ page: 'home' }, '', '/');
        }
      }
      return;
    }

    if (path === '/privacy' || path === '/terms') {
      this.isLoginModalOpen.set(false);
      this.legalPage.set(path === '/privacy' ? 'privacy' : 'terms');
      return;
    }
    if (this.legalPage()) {
      this.legalPage.set(null);
    }

    if (path === '/forgot-password') {
      this.isLoginModalOpen.set(false);
      this.isResetPasswordOpen.set(false);
      this.isForgotPasswordOpen.set(true);
      return;
    }

    if (path === '/reset-password') {
      this.isLoginModalOpen.set(false);
      // The reset page needs the email from the forgot step; without it
      // (e.g. a page refresh) send the user back to the forgot page.
      if (!this.forgotEmail().trim()) {
        this.isResetPasswordOpen.set(false);
        this.isForgotPasswordOpen.set(true);
        if (isPlatformBrowser(this.platformId)) {
          window.history.replaceState({ page: 'forgot-password' }, '', '/forgot-password');
        }
        return;
      }
      this.isForgotPasswordOpen.set(false);
      this.isResetPasswordOpen.set(true);
      return;
    }

    if (this.isForgotPasswordOpen()) {
      this.isForgotPasswordOpen.set(false);
    }
    if (this.isResetPasswordOpen()) {
      this.isResetPasswordOpen.set(false);
    }

    if (path === '/' || path === '') {
      this.clearDashboardAndGateState();
    }
  }

  // ===== DASHBOARD METHODS =====
  openDashboard(section?: string) {
    const currentReq = ++this.navigationRequestId;
    this.isAuthVerifying.set(true);

    if (!this.isAuthenticated()) {
      this.isAuthVerifying.set(false);
      this.isDashboardAuthorized.set(false);
      this.isDashboardOpen.set(false);
      this.isDeviceAuthModalOpen.set(false);
      this.openLoginModal(false);
      if (isPlatformBrowser(this.platformId)) {
        window.history.replaceState({ page: 'home' }, '', '/');
      }
      return;
    }

    // Role check: Ensure user role is permitted to enter dashboard at all
    if (!this.canAccessTab('systems') && !this.canAccessTab('overview')) {
      this.isAuthVerifying.set(false);
      this.isDashboardAuthorized.set(false);
      this.isDashboardOpen.set(false);
      this.showDashboardToast('Access denied: Unauthorized role.');
      return;
    }

    const requestedTab = (section === 'systems' || section === 'overview' || section === 'accounts' || section === 'alerts') ? section : undefined;

    this.deviceAccessService.listDevices(0, 1).subscribe({
      next: (res) => {
        if (currentReq !== this.navigationRequestId || !this.isAuthenticated()) {
          return;
        }
        this.isAuthVerifying.set(false);
        this.isUserLoggedIn.set(true);
        this.isDashboardAuthorized.set(true);

        if (res.data && typeof (res.data as any).totalElements === 'number') {
          this.systemRecordsService.totalElements.set((res.data as any).totalElements);
        }

        const targetTab: 'overview' | 'systems' | 'accounts' | 'alerts' =
          (requestedTab && this.canAccessTab(requestedTab))
            ? requestedTab
            : (this.canAccessTab('overview') ? 'overview' : 'systems');

        if (!this.canAccessTab(targetTab)) {
          this.isDashboardAuthorized.set(false);
          this.isDashboardOpen.set(false);
          this.showDashboardToast('Access denied: Unauthorized destination.');
          if (isPlatformBrowser(this.platformId)) {
            window.history.replaceState({ page: 'home' }, '', '/');
          }
          return;
        }

        let deviceLabel: string | undefined;
        if (res.data?.content && res.data.content.length > 0) {
          const dev = res.data.content[0];
          deviceLabel = dev.systemName || dev.model || dev.deviceCode;
        }

        this.renderDashboard(targetTab, deviceLabel);
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.navigationRequestId) return;
        this.isAuthVerifying.set(false);
        this.isDashboardAuthorized.set(false);
        this.isDashboardOpen.set(false);

        if (err.status === 403) {
          const role = this.currentRole();
          if (role === 'USER') {
            this.openDeviceGate();
          } else if (role === 'DISTRIBUTOR_ADMIN') {
            this.openDistributorGate();
          } else {
            this.showDashboardToast('Access verification required.');
          }
          if (isPlatformBrowser(this.platformId)) {
            window.history.replaceState({ page: 'device-login' }, '', '/device-login');
          }
        } else if (err.status === 401) {
          this.isDeviceAuthModalOpen.set(false);
          this.openLoginModal(false);
          if (isPlatformBrowser(this.platformId)) {
            window.history.replaceState({ page: 'home' }, '', '/');
          }
        } else {
          this.isDeviceAuthModalOpen.set(false);
          this.showDashboardToast('Unable to verify session with server. Click to retry.');
          this.dashboardRetryAction.set(() => this.openDashboard(section));
          if (isPlatformBrowser(this.platformId)) {
            window.history.replaceState({ page: 'home' }, '', '/');
          }
        }
      }
    });
  }

  private renderDashboard(targetTab: 'overview' | 'systems' | 'accounts' | 'alerts', deviceLabel?: string) {
    if (!this.isAuthenticated() || !this.isDashboardAuthorized()) {
      this.isDashboardOpen.set(false);
      return;
    }
    if (!this.canAccessTab(targetTab)) {
      this.isDashboardOpen.set(false);
      this.showDashboardToast('Access denied: Unauthorized destination.');
      return;
    }
    if (deviceLabel) {
      this.activeDashboardDevice.set(deviceLabel);
    }
    this.isDeviceAuthModalOpen.set(false);
    this.isDashboardOpen.set(true);
    this.activeDashboardNav.set(targetTab);
    this.updateDashboardScale();
    if (targetTab === 'systems') {
      this.loadSystems(0);
    } else if (targetTab === 'accounts' && this.currentRole() === 'HYKON_ADMIN') {
      this.loadDistributorDirectory();
    } else if (targetTab === 'overview' && !this.systemRecordsService.isOverviewLoaded()) {
      this.loadOverviewDevices();
    }
    if (isPlatformBrowser(this.platformId)) {
      const targetPath = targetTab === 'systems' ? '/systems' : '/dashboard';
      if (this.normalizePath(window.location.pathname) !== targetPath) {
        window.history.replaceState({ page: targetTab }, '', targetPath);
      }
      if (!this.clockInterval) {
        this.startDashboardClock();
      }
    }
  }

  retryDashboardAuthorization() {
    const retryFn = this.dashboardRetryAction();
    if (retryFn) {
      this.dashboardRetryAction.set(null);
      this.dashboardToast.set('');
      retryFn();
    }
  }

  closeDashboard() {
    this.telemetry.stop();
    this.navigationRequestId++;
    this.systemsRequestId++;
    this.detailRequestId++;
    this.managementRequestId++;
    this.isAuthVerifying.set(false);
    this.isDashboardOpen.set(false);
    this.isDeviceDetailModalOpen.set(false);
    this.isAddSystemModalOpen.set(false);
    this.isPurchaseModalOpen.set(false);
    this.isCreateDistAdminModalOpen.set(false);
    this.isCreateDistributorModalOpen.set(false);
    this.selectedDevice.set(null);
    this.detailError.set(null);
    this.isDetailLoading.set(false);
    this.systemRecordsService.clear();
    this.deviceDropdownOpen.set(false);
    this.connectionDropdownOpen.set(false);
    this.dataSourceDropdownOpen.set(false);
    this.isStatusDropdownOpen.set(false);
    this.isSystemsSidebarOpen.set(false);
    this.distAdminPassword.set('');
    this.distAdminConfirmPassword.set('');
    this.aiResponse.set('');
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
    if (isPlatformBrowser(this.platformId)) {
      const path = this.normalizePath(window.location.pathname);
      if (path === '/dashboard' || path === '/systems') {
        window.history.pushState({ page: 'site' }, '', '/');
      }
      setTimeout(() => {
        const featuresEl = document.getElementById('features-section');
        const scroller = document.querySelector('.viewport-wrapper');
        if (featuresEl && scroller && typeof (scroller as HTMLElement).scrollTo === 'function') {
          (scroller as HTMLElement).scrollTo({ top: featuresEl.offsetTop, behavior: 'smooth' });
        }
      }, 50);
    }
  }

  setDashboardNav(tab: 'overview' | 'systems' | 'accounts' | 'alerts') {
    if (!this.canAccessTab(tab)) {
      this.showDashboardToast('Access denied: You do not have permission to view this tab.');
      return;
    }
    if (!this.isAuthenticated() || !this.isDashboardAuthorized() || !this.isDashboardOpen()) {
      this.openDashboard(tab);
      return;
    }
    this.activeDashboardNav.set(tab);
    if (tab === 'systems') {
      this.loadSystems(0);
    } else if (tab === 'accounts' && (this.currentRole() === 'HYKON_ADMIN' || this.currentRole() === 'DISTRIBUTOR_ADMIN')) {
      this.loadDistributorDirectory();
    } else if (tab === 'overview' && !this.systemRecordsService.isOverviewLoaded()) {
      this.loadOverviewDevices();
    }
    if (isPlatformBrowser(this.platformId)) {
      if (tab === 'systems') {
        if (this.normalizePath(window.location.pathname) !== '/systems') {
          window.history.pushState({ page: 'systems' }, '', '/systems');
        }
      } else if (tab === 'overview') {
        if (this.normalizePath(window.location.pathname) !== '/dashboard') {
          window.history.pushState({ page: 'dashboard' }, '', '/dashboard');
        }
      }
    }
  }

  onBrandClick() {
    if (this.canAccessTab('overview')) {
      this.setDashboardNav('overview');
    } else {
      this.setDashboardNav('systems');
    }
  }

  toggleSampleData() {
    this.dashboardSampleDataActive.update(v => !v);
    this.showDashboardToast(this.dashboardSampleDataActive() ? 'Sample display mode active (data not from live devices)' : 'Sample mode off');
  }

  viewAllSystems() {
    this.setDashboardNav('systems');
  }

  // ===== SYSTEMS / DEVICE PAGE SIGNALS & METHODS =====
  readonly systemRecords = this.systemRecordsService.filteredSystems;
  readonly totalSystemsCount = this.systemRecordsService.totalCount;
  readonly onlineSystemsCount = this.systemRecordsService.onlineCount;
  readonly warningSystemsCount = this.systemRecordsService.warningCount;
  readonly offlineSystemsCount = this.systemRecordsService.offlineCount;
  readonly systemStatusFilter = this.systemRecordsService.statusFilter;
  readonly systemSearchQuery = this.systemRecordsService.searchQuery;
  readonly isSystemLoading = this.systemRecordsService.isLoading;
  readonly systemError = this.systemRecordsService.errorMessage;

  readonly currentPage = this.systemRecordsService.currentPage;
  readonly pageSize = this.systemRecordsService.pageSize;
  readonly totalPages = this.systemRecordsService.totalPages;
  readonly isFirstPage = this.systemRecordsService.isFirst;
  readonly isLastPage = this.systemRecordsService.isLast;

  systemsRequestId = 0;

  // Device details modal state & cancellation token
  // Distributor details popup (opened from the Distributor column in the systems list)
  isDistributorDetailOpen = signal<boolean>(false);
  selectedDistributorId = signal<number | null>(null);
  selectedDistributor = computed(() =>
    this.distributorDirectory().find(d => d.id === this.selectedDistributorId()) ?? null
  );

  openDistributorDetails(distributorId: number | null) {
    if (distributorId === null || !this.isHykonAdminRole()) return;
    this.selectedDistributorId.set(distributorId);
    this.isDistributorDetailOpen.set(true);
    if (this.distributorDirectory().length === 0) {
      this.loadDistributorDirectory();
    }
  }

  // Row-based details: works for every role from the data already in the device record.
  distributorRecord = signal<DeviceResponse | null>(null);

  openDistributorFromRecord(record: DeviceResponse) {
    if (record.distributorId === null || record.distributorId === undefined) return;
    this.distributorRecord.set(record);
    this.selectedDistributorId.set(record.distributorId);
    this.isDistributorDetailOpen.set(true);
    if (this.isHykonAdminRole() && this.distributorDirectory().length === 0) {
      this.loadDistributorDirectory();
    }
  }

  closeDistributorDetails() {
    this.isDistributorDetailOpen.set(false);
    this.selectedDistributorId.set(null);
    this.distributorRecord.set(null);
  }

  isDeviceDetailModalOpen = signal<boolean>(false);
  isDetailLoading = signal<boolean>(false);
  detailError = signal<string | null>(null);
  selectedDevice = signal<DeviceResponse | null>(null);
  detailRequestId = 0;

  isStatusDropdownOpen = signal<boolean>(false);
  isSystemsSidebarOpen = signal<boolean>(false);
  tableSearchQuery = signal<string>('');
  headerSearchQuery = signal<string>('');

  isAddSystemModalOpen = signal<boolean>(false);
  newSystemDeviceCode = signal<string>('');
  newSystemSN = signal<string>('');
  newSystemName = signal<string>('');
  newSystemModel = signal<string>('');
  newSystemBranchId = signal<string>('');
  // Searchable Distributor / Branch dropdowns (shared option list loaded from the backend)
  regOptions = signal<Array<{ id: number; name: string; distributorCode: string; state?: string | null; district?: string | null;
    branches: Array<{ id: number; name: string; branchCode: string; location: string; address?: string | null; pincode?: string | null }> }>>([]);
  regDistId = signal<number | null>(null);
  regBranchId = signal<number | null>(null);
  regDistQuery = signal<string>('');
  regBranchQuery = signal<string>('');
  regDistOpen = signal<boolean>(false);
  regBranchOpen = signal<boolean>(false);

  loadRegOptions(done?: () => void) {
    if (this.isCustomerRole()) return;
    this.managementService.getRegistrationOptions().subscribe({
      next: (res) => {
        const list = res.data?.distributors ?? [];
        this.regOptions.set(list);
        // Drop selections that no longer exist.
        const d = list.find(x => x.id === this.regDistId());
        if (!d) { this.regDistId.set(null); this.regBranchId.set(null); }
        else if (!d.branches.some(b => b.id === this.regBranchId())) { this.regBranchId.set(null); }
        // Single-choice roles (distributor / branch admin): preselect.
        if (!this.isHykonAdminRole() && list.length === 1) {
          if (this.regDistId() === null) this.regDistId.set(list[0].id);
          const cur = list.find(x => x.id === this.regDistId());
          if (cur && cur.branches.length === 1 && this.regBranchId() === null && this.isBranchAdminRole()) {
            this.regBranchId.set(cur.branches[0].id);
          }
          if (this.brDistId() === null && this.isDistributorRole()) this.brDistId.set(list[0].id);
          if (this.isDistributorRole() && !this.branchDistributorCode().trim()) this.branchDistributorCode.set(list[0].distributorCode);
        }
        done?.();
      },
      error: () => { this.regOptions.set([]); done?.(); }
    });
  }

  regSelectedDistributor() { return this.regOptions().find(d => d.id === this.regDistId()) ?? null; }
  regSelectedBranch() { return this.regSelectedDistributor()?.branches.find(b => b.id === this.regBranchId()) ?? null; }
  regDistLabel() { return this.regSelectedDistributor()?.name ?? ''; }
  regBranchLabel() {
    const b = this.regSelectedBranch();
    return b ? this.branchOptionLabel(b) : '';
  }
  branchOptionLabel(b: { name: string; location: string }) { return b.location ? b.name + ' – ' + b.location : b.name; }
  filteredRegDistributors() {
    const q = this.regDistQuery().trim().toLowerCase();
    return this.regOptions().filter(d => !q || d.name.toLowerCase().includes(q) || (d.district ?? '').toLowerCase().includes(q));
  }
  filteredRegBranches() {
    const q = this.regBranchQuery().trim().toLowerCase();
    return (this.regSelectedDistributor()?.branches ?? []).filter(b => !q || b.name.toLowerCase().includes(q) || (b.location ?? '').toLowerCase().includes(q));
  }
  pickRegDistributor(d: { id: number }) {
    if (this.regDistId() !== d.id) { this.regBranchId.set(null); this.regBranchQuery.set(''); }
    this.regDistId.set(d.id);
    this.regDistQuery.set('');
    this.regDistOpen.set(false);
  }
  pickRegBranch(b: { id: number }) {
    this.regBranchId.set(b.id);
    this.regBranchQuery.set('');
    this.regBranchOpen.set(false);
  }
  openRegDist() { this.regDistQuery.set(''); this.regDistOpen.set(true); }
  openRegBranch() { this.regBranchQuery.set(''); this.regBranchOpen.set(true); }

  // Create Branch form: distributor picker
  brDistId = signal<number | null>(null);
  brDistQuery = signal<string>('');
  brDistOpen = signal<boolean>(false);
  brSelectedDistributor() { return this.regOptions().find(d => d.id === this.brDistId()) ?? null; }
  brFilteredDistributors() {
    const q = this.brDistQuery().trim().toLowerCase();
    return this.regOptions().filter(d => !q || d.name.toLowerCase().includes(q) || (d.district ?? '').toLowerCase().includes(q));
  }
  pickBrDistributor(d: { id: number }) { this.brDistId.set(d.id); this.brDistQuery.set(''); this.brDistOpen.set(false); }
  newSystemError = signal<string>('');
  newSystemSuccess = signal<string>('');
  isSubmittingSystem = signal<boolean>(false);

  // Create Branch + Branch Admin modal state (HYKON_ADMIN per distributor, DISTRIBUTOR_ADMIN for own)
  isCreateBranchModalOpen = signal<boolean>(false);
  branchTargetDistributorId = signal<number | null>(null);
  newBranchCode = signal<string>('');
  branchNameInput = signal<string>('');
  branchLocation = signal<string>('');
  branchPincode = signal<string>('');
  branchDistributorCode = signal<string>('');
  branchAddress = signal<string>('');
  branchAdminName = signal<string>('');
  branchAdminEmail = signal<string>('');
  branchAdminPassword = signal<string>('');
  branchAdminConfirm = signal<string>('');
  branchError = signal<string>('');
  isSubmittingBranch = signal<boolean>(false);

  openCreateBranchModal(distributorId: number | null = null, distributorCode: string = '') {
    if (!this.isHykonAdminRole() && !this.isDistributorRole()) return;
    this.branchTargetDistributorId.set(distributorId);
    this.branchDistributorCode.set(distributorCode);
    this.branchAddress.set('');
    this.brDistId.set(distributorId);
    this.brDistQuery.set('');
    this.brDistOpen.set(false);
    this.loadRegOptions();
    this.newBranchCode.set('');
    this.branchNameInput.set('');
    this.branchLocation.set('');
    this.branchPincode.set('');
    this.branchAdminName.set('');
    this.branchAdminEmail.set('');
    this.branchAdminPassword.set('');
    this.branchAdminConfirm.set('');
    this.branchError.set('');
    this.isCreateBranchModalOpen.set(true);
  }

  closeCreateBranchModal() {
    this.isCreateBranchModalOpen.set(false);
    this.branchError.set('');
  }

  /** The distributor whose code was entered in the Create Branch form (null if the code is unknown). */
  branchTypedDistributor() {
    const code = this.branchDistributorCode().trim().toLowerCase();
    if (!code) return null;
    return this.regOptions().find(d => (d.distributorCode ?? '').trim().toLowerCase() === code) ?? null;
  }

  submitCreateBranch() {
    if (this.isSubmittingBranch()) return;
    const typedCode = this.branchDistributorCode().trim();
    if (!typedCode) {
      this.branchError.set('Distributor code is required.');
      return;
    }
    const chosen = this.branchTypedDistributor();
    if (!chosen) {
      this.branchError.set('Distributor code "' + typedCode + '" was not found.');
      return;
    }
    const selectedDistributorId = chosen.id;
    const request = {
      branchCode: this.newBranchCode().trim(),
      branchName: this.branchNameInput().trim(),
      location: this.branchLocation().trim(),
      address: this.branchAddress().trim(),
      adminName: this.branchAdminName().trim(),
      adminEmail: this.branchAdminEmail().trim(),
      adminPassword: this.branchAdminPassword(),
      confirmPassword: this.branchAdminConfirm()
    };
    if (!request.branchName) {
      this.branchError.set('Branch name is required.');
      return;
    }
    if (!request.branchCode) {
      this.branchError.set('New branch code is required.');
      return;
    }
    const codeTaken = this.regOptions().some(d => d.branches.some(b =>
      (b.branchCode ?? '').trim().toLowerCase() === request.branchCode.toLowerCase()));
    if (codeTaken) {
      this.branchError.set('This branch code is already used. Enter a new unique branch code.');
      return;
    }
    if (!request.location) {
      this.branchError.set('Branch location is required.');
      return;
    }
    if (!request.adminName || !request.adminEmail || !request.adminPassword) {
      this.branchError.set('Branch admin name, email and password are required.');
      return;
    }
    if (!request.address) {
      this.branchError.set('Branch official address is required.');
      return;
    }
    if (request.adminPassword !== request.confirmPassword) {
      this.branchError.set('Passwords do not match.');
      return;
    }

    this.branchError.set('');
    this.isSubmittingBranch.set(true);
    const chosenCode = chosen.distributorCode;
    const branchCall$ = this.managementService.createBranchWithAdmin(
      this.isHykonAdminRole() ? selectedDistributorId : null,
      this.isHykonAdminRole() ? request : { ...request, distributorCode: chosenCode });
    branchCall$.subscribe({
      next: () => {
        this.isSubmittingBranch.set(false);
        this.closeCreateBranchModal();
        this.showDashboardToast('Branch and branch admin created successfully.');
        this.loadRegOptions();
        if (this.isHykonAdminRole()) {
          this.loadDistributorDirectory();
        }
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmittingBranch.set(false);
        const body = err.error;
        const fieldMsg = body?.errors ? (Object.values(body.errors)[0] as string) : '';
        this.branchError.set(fieldMsg || this.extractErrorMessage(err, 'Failed to create branch.'));
      }
    });
  }

  // Purchase Recording Modal state
  isPurchaseModalOpen = signal<boolean>(false);
  purchaseCustomerEmail = signal<string>('');
  purchaseDeviceId = signal<string>('');
  purchaseCustomerUserId = signal<string>('');
  purchaseReference = signal<string>('');
  purchaseError = signal<string>('');
  purchaseSuccess = signal<string>('');
  isSubmittingPurchase = signal<boolean>(false);

  // HYKON Admin Provisioning Modals state
  isCreateDistAdminModalOpen = signal<boolean>(false);
  distAdminName = signal<string>('');
  distAdminEmail = signal<string>('');
  distAdminPassword = signal<string>('');
  distAdminConfirmPassword = signal<string>('');
  distAdminError = signal<string>('');
  distAdminSuccess = signal<string>('');
  isSubmittingDistAdmin = signal<boolean>(false);
  lastCreatedAdminId = signal<number | null>(null);

  isCreateDistributorModalOpen = signal<boolean>(false);
  distCode = signal<string>('');
  distName = signal<string>('');
  distAdminUserId = signal<string>('');
  availableDistAdmins = signal<Array<{ id: number; name: string; email: string }>>([]);
  distBranchCode = signal<string>('');
  distBranchName = signal<string>('');
  distLocation = signal<string>('');
  distPincode = signal<string>('');
  distAddress = signal<string>('');
  distState = signal<string>('Kerala');
  distDistrict = signal<string>('');
  distError = signal<string>('');
  distSuccess = signal<string>('');
  isSubmittingDistributor = signal<boolean>(false);

  // Overseer: add a new distributor with its own login (email + password + unique distributor code)
  isNewDistModalOpen = signal<boolean>(false);
  newDistName = signal<string>('');
  newDistCode = signal<string>('');
  newDistState = signal<string>('Kerala');
  newDistDistrict = signal<string>('');
  newDistEmail = signal<string>('');
  newDistPassword = signal<string>('');
  newDistConfirm = signal<string>('');
  newDistError = signal<string>('');
  isSubmittingNewDist = signal<boolean>(false);

  openNewDistModal() {
    if (!this.isOverseerRole() && !this.isHykonAdminRole()) return;
    this.newDistName.set('');
    this.newDistCode.set('');
    this.newDistDistrict.set('');
    this.newDistEmail.set('');
    this.newDistPassword.set('');
    this.newDistConfirm.set('');
    this.newDistError.set('');
    this.isNewDistModalOpen.set(true);
  }

  closeNewDistModal() {
    this.isNewDistModalOpen.set(false);
    this.newDistPassword.set('');
    this.newDistConfirm.set('');
    this.newDistError.set('');
  }

  submitNewDistributor() {
    if ((!this.isOverseerRole() && !this.isHykonAdminRole()) || this.isSubmittingNewDist()) return;
    const request = {
      name: this.newDistName().trim(),
      distributorCode: this.newDistCode().trim(),
      state: this.newDistState().trim(),
      district: this.newDistDistrict().trim(),
      email: this.newDistEmail().trim(),
      password: this.newDistPassword(),
      confirmPassword: this.newDistConfirm()
    };
    if (!request.name || request.name.length < 2) {
      this.newDistError.set('Full name is required (at least 2 characters).');
      return;
    }
    if (!request.distributorCode) {
      this.newDistError.set('Distributor code is required.');
      return;
    }
    if (!request.state || !request.district) {
      this.newDistError.set('State and district are required.');
      return;
    }
    if (!request.email || !request.email.includes('@')) {
      this.newDistError.set('A valid login email is required.');
      return;
    }
    if (!request.password || request.password.length < 8) {
      this.newDistError.set('Password must be at least 8 characters.');
      return;
    }
    if (request.password !== request.confirmPassword) {
      this.newDistError.set('Passwords do not match.');
      return;
    }
    this.newDistError.set('');
    this.isSubmittingNewDist.set(true);
    this.managementService.createDistributorWithLogin(request).subscribe({
      next: () => {
        this.isSubmittingNewDist.set(false);
        this.closeNewDistModal();
        this.showDashboardToast('Distributor and login created successfully.');
        this.loadDistributorDirectory();
        this.loadRegOptions();
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmittingNewDist.set(false);
        const fieldMsg = err.error?.errors ? (Object.values(err.error.errors)[0] as string) : '';
        this.newDistError.set(fieldMsg || this.extractErrorMessage(err, 'Failed to create distributor.'));
      }
    });
  }

  // Request cancellation tokens
  managementRequestId = 0;

  toggleStatusDropdown(event?: Event) {
    if (event) event.stopPropagation();
    this.isStatusDropdownOpen.update(v => !v);
  }

  /** Live status of a system on the list, or null until it has loaded. */
  liveStatusOf(id: number): 'ONLINE' | 'WARNING' | 'OFFLINE' | 'NO_DATA' | null {
    return this.systemRecordsService.liveStatus()[id]?.status ?? null;
  }

  liveLabel(id: number): string {
    switch (this.liveStatusOf(id)) {
      case 'ONLINE': return 'Online';
      case 'WARNING': return 'Warning';
      case 'OFFLINE': return 'Offline';
      case 'NO_DATA': return 'No data';
      default: return '—';
    }
  }

  /** "12 s ago", "5 min ago"... for the last reading of a system; empty when it never reported. */
  lastSeenText(id: number): string {
    const at = this.systemRecordsService.liveStatus()[id]?.lastReadingAt;
    if (!at) return '';
    const sec = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 1000));
    if (sec < 60) return sec + ' s ago';
    if (sec < 3600) return Math.floor(sec / 60) + ' min ago';
    if (sec < 86400) return Math.floor(sec / 3600) + ' h ago';
    return Math.floor(sec / 86400) + ' d ago';
  }

  /** Number shown next to a status filter option (whole fleet, not just this page); null until known. */
  statusOptionCount(kind: 'online' | 'warning' | 'offline' | 'nodata'): number | null {
    const f = this.fleetStatus();
    if (!f) return null;
    return kind === 'nodata' ? f.noData : f[kind];
  }

  statusFilterLabel(): string {
    switch (this.systemStatusFilter()) {
      case 'online': return 'Online';
      case 'warning': return 'Warning';
      case 'offline': return 'Offline';
      case 'nodata': return 'No data';
      default: return 'All statuses';
    }
  }

  selectStatusFilter(status: 'all' | SystemStatus, event?: Event) {
    if (event) event.stopPropagation();
    this.systemRecordsService.setStatusFilter(status);
    this.isStatusDropdownOpen.set(false);
  }

  onTableSearchInput(query: string) {
    this.tableSearchQuery.set(query);
    this.systemRecordsService.setSearchQuery(query);
  }

  onHeaderSearchInput(query: string) {
    this.headerSearchQuery.set(query);
    this.systemRecordsService.setSearchQuery(query);
  }

  executeTableSearch() {
    this.systemRecordsService.setSearchQuery(this.tableSearchQuery());
  }

  clearSystemFilters() {
    this.systemRecordsService.clearFilters();
    this.tableSearchQuery.set('');
    this.headerSearchQuery.set('');
    this.isStatusDropdownOpen.set(false);
  }

  loadSystems(page: number = 0) {
    if (!this.isAuthenticated() || !this.isDashboardAuthorized()) {
      return;
    }

    const currentReq = ++this.systemsRequestId;
    this.loadFleetStatus();   // the Online / Warning / Offline cards above the list
    this.systemRecordsService.loadSystems(page, this.pageSize()).subscribe({
      next: (res) => {
        if (currentReq !== this.systemsRequestId || !this.isAuthenticated() || !this.isDashboardAuthorized()) {
          return;
        }

        if (res.data) {
          this.systemRecordsService.setPageData(res.data);
        } else {
          this.systemRecordsService.setError('No response data received from server.');
        }
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.systemsRequestId) return;

        if (err.status === 401) {
          this.systemRecordsService.clear();
          this.clearDashboardAndGateState();
          this.openLoginModal(false);
          if (isPlatformBrowser(this.platformId)) {
            window.history.replaceState({ page: 'home' }, '', '/');
          }
        } else if (err.status === 403) {
          this.systemRecordsService.clear();
          this.clearDashboardAndGateState();
          const role = this.currentRole();
          if (role === 'DISTRIBUTOR_ADMIN') {
            this.openDistributorGate();
          } else {
            this.openDeviceGate();
          }
          if (isPlatformBrowser(this.platformId)) {
            window.history.replaceState({ page: 'device-login' }, '', '/device-login');
          }
        } else {
          const detail = err.error?.message || (err.statusText && err.statusText !== 'OK' ? err.statusText : null);
          const msg = detail ? `Failed to load systems: ${detail}` : 'Unable to load systems from server. Please try again.';
          this.systemRecordsService.setError(msg);
        }
      }
    });
  }

  goToPreviousPage() {
    if (!this.isFirstPage() && this.currentPage() > 0) {
      this.loadSystems(this.currentPage() - 1);
    }
  }

  goToNextPage() {
    if (!this.isLastPage() && this.currentPage() < this.totalPages() - 1) {
      this.loadSystems(this.currentPage() + 1);
    }
  }

  retryLoadSystems() {
    this.loadSystems(this.currentPage());
  }

  getPageEndCount(): number {
    const total = this.totalSystemsCount();
    const currentEnd = (this.currentPage() + 1) * this.pageSize();
    return Math.min(currentEnd, typeof total === 'number' ? total : 0);
  }

  telemetryValue(value: number | null | undefined): string {
    return typeof value === 'number' && Number.isFinite(value)
      ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
      : '—';
  }

  /** Readable names for common extra readings; anything else is made readable from its key. */
  private static readonly EXTRA_LABELS: Record<string, string> = {
    heatsink_temp_c: 'Heatsink temperature',
    inverter_temp_c: 'Inverter temperature',
    battery_temp_c: 'Battery temperature',
    ambient_temp_c: 'Ambient temperature',
    rated_power_w: 'Rated power',
    pv_power_w: 'Solar (PV) power',
    pv_voltage_v: 'Solar (PV) voltage',
    pv_current_a: 'Solar (PV) current',
    fan_rpm: 'Fan speed',
    energy_today_kwh: 'Energy today',
    energy_total_kwh: 'Total energy'
  };
  private static readonly UNIT_BY_SUFFIX: Record<string, string> = {
    v: 'V', a: 'A', w: 'W', c: '°C', hz: 'Hz', percent: '%', rpm: 'rpm', kwh: 'kWh', wh: 'Wh'
  };

  /** Extra (non-standard) readings of the latest reading, ready to show as "More readings". */
  extraReadingList(
    reading: { extraMeasurements?: Record<string, { value: number | null; unit: string | null }> } | null | undefined
  ): { key: string; label: string; value: number | null; unit: string }[] {
    const extras = reading?.extraMeasurements;
    if (!extras) return [];
    return Object.entries(extras).map(([key, m]) => {
      const parts = key.split('_');
      const suffix = parts.length > 1 ? parts[parts.length - 1] : '';
      const fromKey = App.UNIT_BY_SUFFIX[suffix] ?? '';
      const words = (App.UNIT_BY_SUFFIX[suffix] ? parts.slice(0, -1) : parts).join(' ');
      const label = App.EXTRA_LABELS[key] ?? (words.charAt(0).toUpperCase() + words.slice(1));
      const unit = m.unit === 'C' ? '°C' : (m.unit ?? fromKey);
      return { key, label, value: m.value ?? null, unit };
    });
  }

  telemetryConnectionLabel(): string {
    const labels = {
      LOADING: 'Telemetry not connected — checking for readings',
      NO_DATA: 'Telemetry not connected',
      ONLINE: 'Online',
      OFFLINE: 'Offline',
      ERROR: 'Connection unavailable',
    };
    return labels[this.telemetry.connectionStatus()];
  }

  telemetryNotice(): string {
    const reading = this.telemetry.reading();
    const simulation = reading?.simulated
      ? 'Simulated data — demonstration values, not actual inverter measurements. '
      : '';

    if (this.telemetry.error()) return this.telemetry.error()!;

    switch (this.telemetry.connectionStatus()) {
      case 'LOADING':
        return 'Loading telemetry for this device...';
      case 'NO_DATA':
        return 'No telemetry readings have been received for this device.';
      case 'OFFLINE':
        return simulation + 'Device offline. Showing its last received readings.';
      default:
        return simulation + 'Readings update automatically.';
    }
  }

  telemetryFlowDirection(
    kind: 'grid' | 'battery' | 'load'
  ): 'forward' | 'reverse' | 'none' {
    const reading = this.telemetry.reading();
    if (!reading || this.telemetry.connectionStatus() !== 'ONLINE'
        || !['LINE', 'BATTERY', 'BYPASS'].includes(reading.operatingMode)) {
      return 'none';
    }

    if (kind === 'grid') {
      if (reading.grid.present !== true
          || !['LINE', 'BYPASS'].includes(reading.operatingMode)) {
        return 'none';
      }
      const power = reading.grid.inputPowerW;
      if (typeof power !== 'number' || !Number.isFinite(power)) return 'none';
      return power > 0 ? 'reverse' : power < 0 ? 'forward' : 'none';
    }

    if (kind === 'battery') {
      const voltage = reading.battery.voltageV;
      const current = reading.battery.currentA;
      if (typeof voltage !== 'number' || !Number.isFinite(voltage)
          || voltage <= 0 || typeof current !== 'number'
          || !Number.isFinite(current)) return 'none';
      return current > 0 ? 'forward' : current < 0 ? 'reverse' : 'none';
    }

    const voltage = reading.load.voltageV;
    const power = reading.load.outputPowerW;
    return typeof voltage === 'number' && Number.isFinite(voltage)
      && voltage > 0 && typeof power === 'number'
      && Number.isFinite(power) && power > 0
        ? 'forward'
        : 'none';
  }

  telemetryFlowLabel(kind: 'grid' | 'battery' | 'load'): string {
    const direction = this.telemetryFlowDirection(kind);

    if (kind === 'grid') {
      return direction === 'reverse' ? 'Importing from grid'
        : direction === 'forward' ? 'Exporting to grid' : 'Input power';
    }
    if (kind === 'battery') {
      return direction === 'forward' ? 'Charging'
        : direction === 'reverse' ? 'Discharging' : 'State of charge';
    }
    return direction === 'forward' ? 'Supplying load' : 'Output power';
  }

  openDeviceDetails(id: number) {
    this.telemetry.stop();
    const currentReq = ++this.detailRequestId;
    this.isDetailLoading.set(true);
    this.detailError.set(null);
    this.selectedDevice.set(null);
    this.isDeviceDetailModalOpen.set(true);

    this.deviceAccessService.getDevice(id).subscribe({
      next: (res) => {
        if (currentReq !== this.detailRequestId || !this.isAuthenticated() || !this.isDeviceDetailModalOpen()) {
          return;
        }

        this.isDetailLoading.set(false);
        this.detailError.set(null);
        this.selectedDevice.set(res.data);
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.detailRequestId) return;
        this.isDetailLoading.set(false);
        this.selectedDevice.set(null);

        if (err.status === 404) {
          this.detailError.set('Device not found or unavailable');
        } else if (err.status === 401) {
          this.closeDeviceDetailsModal();
          this.clearDashboardAndGateState();
          this.openLoginModal(false);
        } else if (err.status === 403) {
          this.closeDeviceDetailsModal();
          this.clearDashboardAndGateState();
          if (this.currentRole() === 'USER') {
            this.openDeviceGate();
          } else {
            this.openDistributorGate();
          }
        } else {
          this.detailError.set('Unable to load device details. Please try again.');
        }
      }
    });
  }

  closeDeviceDetailsModal() {
    this.telemetry.stop();
    this.detailRequestId++;
    this.isDeviceDetailModalOpen.set(false);
    this.selectedDevice.set(null);
    this.detailError.set(null);
    this.isDetailLoading.set(false);
    this.clearConnectionResults();
    this.resetConnectionProgress();
    this.resetDeviceManage();
  }

  extractErrorMessage(err: HttpErrorResponse, fallback: string): string {
    if (err.status === 0) {
      return 'Network communication failed or timed out. Please check existing records to confirm whether this action completed before submitting again.';
    }
    if (err.error) {
      if (err.error.errors && typeof err.error.errors === 'object') {
        const errorValues = Object.values(err.error.errors);
        if (errorValues.length > 0 && typeof errorValues[0] === 'string') {
          return errorValues.join('. ');
        }
      }
      if (err.error.message && typeof err.error.message === 'string') {
        return err.error.message;
      }
      if (err.error.error && typeof err.error.error === 'string') {
        return err.error.error;
      }
    }
    if (err.statusText && err.statusText !== 'OK') {
      return `${fallback}: ${err.statusText}`;
    }
    return fallback;
  }

  openAddSystemModal() {
    if (this.isCustomerRole()) return;
    this.newSystemError.set('');
    this.newSystemSuccess.set('');
    this.regDistQuery.set('');
    this.regBranchQuery.set('');
    this.isAddSystemModalOpen.set(true);
    this.loadRegOptions();
  }

  closeAddSystemModal() {
    this.managementRequestId++;
    this.isAddSystemModalOpen.set(false);
    this.newSystemError.set('');
    this.newSystemSuccess.set('');
  }

  submitAddSystem() {
    if (this.isCustomerRole()) {
      this.newSystemError.set('Only administrators can register devices.');
      return;
    }
    if (this.isSubmittingSystem()) return;

    const deviceCode = this.newSystemDeviceCode().trim();
    const serialNumber = this.newSystemSN().trim();
    const systemName = this.newSystemName().trim();
    const branchIdStr = String(this.newSystemBranchId() ?? '').trim();


    this.newSystemError.set('');
    this.newSystemSuccess.set('');

    if (!deviceCode) {
      this.newSystemError.set('Device ID is required.');
      return;
    }
    if (deviceCode.length > 100) {
      this.newSystemError.set('Device ID must not exceed 100 characters.');
      return;
    }
    if (!serialNumber) {
      this.newSystemError.set('Serial number is required.');
      return;
    }
    if (serialNumber.length > 150) {
      this.newSystemError.set('Serial number must not exceed 150 characters.');
      return;
    }

    // Serial number: YYMM + 5-digit running number that restarts each month (e.g. 261100001).
    // Device ID: <model>-<number>, independent of the serial (serial numbers repeat across months).
    const serialRegex = /^(\d{2})(0[1-9]|1[0-2])(\d{5})$/;
    const serialMatch = serialNumber.match(serialRegex);
    if (!serialMatch) {
      this.newSystemError.set('Serial number must be in format YYMM + five-digit device number (month 01-12, device 00001-99999, e.g. 261100001).');
      return;
    }
    if (parseInt(serialMatch[3], 10) < 1) {
      this.newSystemError.set('Serial number device number must be between 00001 and 99999.');
      return;
    }

    if (!/^[a-zA-Z0-9]+-\d+$/.test(deviceCode)) {
      this.newSystemError.set('Device ID must be in format <model>-<number> (e.g. halo1200-1).');
      return;
    }
    if (!systemName) {
      this.newSystemError.set('System name is required.');
      return;
    }
    if (systemName.length > 150) {
      this.newSystemError.set('System name must not exceed 150 characters.');
      return;
    }

    const distributorId = this.regDistId();
    let branchId: number | null = this.regBranchId();
    if (branchId === null && branchIdStr) {
      const parsed = parseInt(branchIdStr, 10);
      if (isNaN(parsed) || parsed <= 0) {
        this.newSystemError.set('Branch ID must be a positive number.');
        return;
      }
      branchId = parsed;
    }
    if (branchId === null) {
      const sel = this.regSelectedDistributor();
      this.newSystemError.set(sel && sel.branches.length === 0
        ? 'Add a branch for this distributor before registering a system.'
        : 'Select a distributor and a branch.');
      return;
    }

    this.isSubmittingSystem.set(true);
    const currentReq = ++this.managementRequestId;

    this.managementService.registerDevice({
      deviceCode,
      serialNumber,
      systemName,
      model: null,
      branchId,
      ...(distributorId !== null ? { distributorId } : {})
    }).subscribe({
      next: (res) => {
        if (currentReq !== this.managementRequestId || !this.isAuthenticated() || !this.isDashboardAuthorized() || !this.isAddSystemModalOpen()) {
          return;
        }
        this.isSubmittingSystem.set(false);
        this.closeAddSystemModal();
        this.newSystemDeviceCode.set('');
        this.newSystemSN.set('');
        this.newSystemName.set('');
        this.newSystemModel.set('');
        this.newSystemBranchId.set('');
        this.regDistId.set(null);
        this.regBranchId.set(null);
        this.showDashboardToast('Device registered successfully.');
        this.loadSystems(0);
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.managementRequestId) return;
        this.isSubmittingSystem.set(false);

        if (err.status === 401) {
          this.closeAddSystemModal();
          this.clearDashboardAndGateState();
          this.openLoginModal(false);
        } else if (err.status === 403) {
          this.closeAddSystemModal();
          if (this.currentRole() === 'DISTRIBUTOR_ADMIN') {
            this.clearDashboardAndGateState();
            this.openDistributorGate();
          } else {
            this.showDashboardToast('Access denied: You do not have permission to register devices.');
          }
        } else {
          this.newSystemError.set(this.extractErrorMessage(err, 'Failed to register device. Please verify fields and try again.'));
        }
      }
    });
  }

  // ===== PURCHASE ELIGIBILITY RECORDING =====
  openPurchaseModal() {
    if (this.isCustomerRole()) return;
    this.purchaseError.set('');
    this.purchaseSuccess.set('');
    this.isPurchaseModalOpen.set(true);
  }

  closePurchaseModal() {
    this.managementRequestId++;
    this.isPurchaseModalOpen.set(false);
    this.purchaseError.set('');
    this.purchaseSuccess.set('');
  }

  submitRecordPurchase() {
    if (this.isCustomerRole()) {
      this.purchaseError.set('Only administrators can record purchases.');
      return;
    }
    if (this.isSubmittingPurchase()) return;

    const deviceIdStr = String(this.purchaseDeviceId() ?? '').trim();
    const customerUserIdStr = String(this.purchaseCustomerUserId() ?? '').trim();
    const purchaseRef = this.purchaseReference().trim();

    this.purchaseError.set('');
    this.purchaseSuccess.set('');

    const deviceId = parseInt(deviceIdStr, 10);
    if (!deviceIdStr || isNaN(deviceId) || deviceId <= 0) {
      this.purchaseError.set('A valid positive numeric Device ID is required.');
      return;
    }

    const customerEmail = this.purchaseCustomerEmail().trim().toLowerCase();
    const customerUserId = parseInt(customerUserIdStr, 10);
    if (customerEmail) {
      if (!customerEmail.includes('@')) {
        this.purchaseError.set('Please enter a valid customer email address.');
        return;
      }
    } else if (!customerUserIdStr || isNaN(customerUserId) || customerUserId <= 0) {
      this.purchaseError.set('A valid positive numeric Customer User ID is required.');
      return;
    }

    if (!purchaseRef) {
      this.purchaseError.set('Purchase reference is required.');
      return;
    }
    if (purchaseRef.length > 150) {
      this.purchaseError.set('Purchase reference must not exceed 150 characters.');
      return;
    }

    this.isSubmittingPurchase.set(true);
    const currentReq = ++this.managementRequestId;

    this.managementService.recordDevicePurchase({
      deviceId,
      ...(customerEmail ? { customerEmail } : { customerUserId }),
      purchaseReference: purchaseRef
    }).subscribe({
      next: (res) => {
        if (currentReq !== this.managementRequestId || !this.isAuthenticated() || !this.isDashboardAuthorized() || !this.isPurchaseModalOpen()) {
          return;
        }
        this.isSubmittingPurchase.set(false);
        this.closePurchaseModal();
        this.purchaseDeviceId.set('');
        this.purchaseCustomerUserId.set('');
        this.purchaseCustomerEmail.set('');
        this.purchaseReference.set('');
        this.showDashboardToast('Purchase eligibility recorded successfully.');
        this.loadSystems(this.currentPage());
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.managementRequestId) return;
        this.isSubmittingPurchase.set(false);

        if (err.status === 401) {
          this.closePurchaseModal();
          this.clearDashboardAndGateState();
          this.openLoginModal(false);
        } else if (err.status === 403) {
          this.closePurchaseModal();
          if (this.currentRole() === 'DISTRIBUTOR_ADMIN') {
            this.clearDashboardAndGateState();
            this.openDistributorGate();
          } else {
            this.showDashboardToast('Access denied: You do not have permission to record purchases.');
          }
        } else {
          this.purchaseError.set(this.extractErrorMessage(err, 'Failed to record purchase. Please verify fields and try again.'));
        }
      }
    });
  }

  // ===== HYKON ADMIN PROVISIONING =====
  openCreateDistAdminModal() {
    if (this.currentRole() !== 'HYKON_ADMIN') return;
    this.distAdminError.set('');
    this.distAdminSuccess.set('');
    this.isCreateDistAdminModalOpen.set(true);
  }

  closeCreateDistAdminModal() {
    this.managementRequestId++;
    this.isCreateDistAdminModalOpen.set(false);
    this.distAdminPassword.set('');
    this.distAdminConfirmPassword.set('');
    this.distAdminError.set('');
    this.distAdminSuccess.set('');
  }

  submitCreateDistAdmin() {
    if (this.currentRole() !== 'HYKON_ADMIN') {
      this.distAdminError.set('HYKON_ADMIN access is required.');
      return;
    }
    if (this.isSubmittingDistAdmin()) return;

    const name = this.distAdminName().trim();
    const email = this.distAdminEmail().trim();
    const password = this.distAdminPassword();
    const confirmPassword = this.distAdminConfirmPassword();

    this.distAdminError.set('');
    this.distAdminSuccess.set('');

    if (!name || name.length < 2) {
      this.distAdminError.set('Name must be at least 2 characters.');
      return;
    }
    if (!email || !email.includes('@')) {
      this.distAdminError.set('Valid email address is required.');
      return;
    }
    if (!password || password.length < 8) {
      this.distAdminError.set('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      this.distAdminError.set('Passwords do not match.');
      return;
    }

    this.isSubmittingDistAdmin.set(true);
    const currentReq = ++this.managementRequestId;

    this.managementService.createDistributorAdmin({
      name,
      email,
      password,
      confirmPassword
    }).subscribe({
      next: (res) => {
        if (currentReq !== this.managementRequestId || !this.isAuthenticated() || !this.isDashboardAuthorized() || !this.isCreateDistAdminModalOpen()) {
          return;
        }
        this.isSubmittingDistAdmin.set(false);
        const adminId = res.data?.id;
        if (adminId) {
          this.lastCreatedAdminId.set(adminId);
          this.distAdminUserId.set(String(adminId));
        }
        this.closeCreateDistAdminModal();
        this.distAdminName.set('');
        this.distAdminEmail.set('');
        this.distAdminPassword.set('');
        this.distAdminConfirmPassword.set('');
        this.showDashboardToast(`Distributor administrator #${adminId || ''} created successfully.`);
        // Auto-open distributor creation pre-filled with admin ID
        this.openCreateDistributorModal();
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.managementRequestId) return;
        this.isSubmittingDistAdmin.set(false);

        if (err.status === 401) {
          this.closeCreateDistAdminModal();
          this.clearDashboardAndGateState();
          this.openLoginModal(false);
        } else if (err.status === 403) {
          this.closeCreateDistAdminModal();
          if (this.currentRole() === 'DISTRIBUTOR_ADMIN') {
            this.clearDashboardAndGateState();
            this.openDistributorGate();
          } else {
            this.showDashboardToast('Access denied: HYKON_ADMIN access is required.');
          }
        } else {
          this.distAdminError.set(this.extractErrorMessage(err, 'Failed to create distributor administrator.'));
        }
      }
    });
  }

  openCreateDistributorModal() {
    if (this.currentRole() !== 'HYKON_ADMIN' && !this.isOverseerRole()) return;
    if (this.lastCreatedAdminId() && !this.distAdminUserId()) {
      this.distAdminUserId.set(String(this.lastCreatedAdminId()));
    }
    this.distError.set('');
    this.distSuccess.set('');
    this.isCreateDistributorModalOpen.set(true);
    this.loadAvailableDistAdmins();
  }

  loadAvailableDistAdmins() {
    const logins$ = this.isOverseerRole()
      ? this.managementService.listDistributorLogins()
      : this.managementService.listAvailableDistributorAdmins();
    logins$.subscribe({
      next: (res) => this.availableDistAdmins.set(res.data ?? []),
      error: () => this.availableDistAdmins.set([])
    });
  }

  closeCreateDistributorModal() {
    this.managementRequestId++;
    this.isCreateDistributorModalOpen.set(false);
    this.distError.set('');
    this.distSuccess.set('');
  }

  submitCreateDistributor() {
    if (this.currentRole() !== 'HYKON_ADMIN' && !this.isOverseerRole()) {
      this.distError.set('HYKON_ADMIN access is required.');
      return;
    }
    if (this.isSubmittingDistributor()) return;

    const distributorCode = this.distCode().trim();
    const name = this.distName().trim();
    const adminUserIdStr = String(this.distAdminUserId() ?? '').trim();
    const state = this.distState().trim();
    const district = this.distDistrict().trim();
    const branchCode = this.distBranchCode().trim();
    const branchName = this.distBranchName().trim();
    const location = this.distLocation().trim();
    const address = this.distAddress().trim();
    const pincode = this.distPincode().trim();

    this.distError.set('');
    this.distSuccess.set('');

    const administratorUserId = parseInt(adminUserIdStr, 10);
    if (!adminUserIdStr || isNaN(administratorUserId) || administratorUserId <= 0) {
      this.distError.set('Select the distributor administrator account.');
      return;
    }
    if (!distributorCode) {
      this.distError.set('Distributor ID is required.');
      return;
    }
    if (distributorCode.length > 100) {
      this.distError.set('Distributor ID must not exceed 100 characters.');
      return;
    }
    if (!name) {
      this.distError.set('Distributor name is required.');
      return;
    }
    if (name.length > 150) {
      this.distError.set('Distributor name must not exceed 150 characters.');
      return;
    }
    if (!state) {
      this.distError.set('State is required.');
      return;
    }
    if (!district) {
      this.distError.set('District is required.');
      return;
    }
    if (!branchCode) { this.distError.set('Initial branch code is required.'); return; }
    if (!branchName) { this.distError.set('Branch name is required.'); return; }
    if (!location) { this.distError.set('Branch locality is required.'); return; }
    if (!address) { this.distError.set('Branch address is required.'); return; }
    if (!/^[0-9]{6}$/.test(pincode)) { this.distError.set('PIN code must be exactly 6 digits.'); return; }

    this.isSubmittingDistributor.set(true);
    const currentReq = ++this.managementRequestId;

    const createCall$ = this.isOverseerRole()
      ? this.managementService.registerDistributorAsOverseer.bind(this.managementService)
      : this.managementService.createDistributor.bind(this.managementService);
    createCall$({
      distributorCode,
      name,
      administratorUserId,
      branchCode,
      branchName,
      location,
      address,
      pincode,
      state,
      district
    }).subscribe({
      next: (res) => {
        if (currentReq !== this.managementRequestId || !this.isAuthenticated() || !this.isDashboardAuthorized() || !this.isCreateDistributorModalOpen()) {
          return;
        }
        this.isSubmittingDistributor.set(false);
        this.closeCreateDistributorModal();
        this.distCode.set('');
        this.distName.set('');
        this.distAdminUserId.set('');
        this.distBranchCode.set('');
        this.distBranchName.set('');
        this.distLocation.set('');
        this.distDistrict.set('');
        this.distPincode.set('');
        this.lastCreatedAdminId.set(null);
        this.showDashboardToast('Distributor and initial branch created successfully.');
        this.distAddress.set('');
        this.loadDistributorDirectory();
        this.loadRegOptions();
      },
      error: (err: HttpErrorResponse) => {
        if (currentReq !== this.managementRequestId) return;
        this.isSubmittingDistributor.set(false);

        if (err.status === 401) {
          this.closeCreateDistributorModal();
          this.clearDashboardAndGateState();
          this.openLoginModal(false);
        } else if (err.status === 403) {
          this.closeCreateDistributorModal();
          if (this.currentRole() === 'DISTRIBUTOR_ADMIN') {
            this.clearDashboardAndGateState();
            this.openDistributorGate();
          } else {
            this.showDashboardToast('Access denied: HYKON_ADMIN access is required.');
          }
        } else {
          const detail = this.extractErrorMessage(err, 'Failed to create distributor.');
          const adminHint = this.distAdminUserId()
            ? ` (Note: Administrator account #${this.distAdminUserId()} remains created; you may adjust details and retry.)`
            : '';
          this.distError.set(detail + adminHint);
        }
      }
    });
  }

  toggleSystemsSidebar() {
    this.isSystemsSidebarOpen.update(v => !v);
  }

  updateDashboardScale() {
    if (!isPlatformBrowser(this.platformId)) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const scale = Math.min(w / 1376, Math.max(h - 56, 300) / 768);
    document.documentElement.style.setProperty('--dashboard-scale', String(scale));
  }

  private startDashboardClock() {
    if (!isPlatformBrowser(this.platformId)) return;
    const updateTime = () => {
      const now = new Date();
      this.dashboardClock.set(now.toLocaleTimeString('en-US', { hour12: false }));
    };
    updateTime();
    this.clockInterval = setInterval(updateTime, 1000);
  }

  showDashboardToast(message: string) {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.dashboardToast.set(message);
    this.toastTimer = setTimeout(() => {
      this.dashboardToast.set('');
    }, 3200);
  }

  triggerRefresh(sectionName: string, event?: Event) {
    if (event) event.stopPropagation();
    this.showDashboardToast(`Synchronized ${sectionName} telemetry from Inverter`);
  }

  toggleDeviceDropdown(event: Event) {
    event.stopPropagation();
    this.deviceDropdownOpen.update(v => !v);
    this.connectionDropdownOpen.set(false);
    this.dataSourceDropdownOpen.set(false);
  }

  selectDevice(device: string) {
    this.activeDashboardDevice.set(device);
    this.deviceDropdownOpen.set(false);
    this.showDashboardToast(`Active device switched to ${device}`);
  }

  toggleConnectionDropdown(event: Event) {
    event.stopPropagation();
    this.connectionDropdownOpen.update(v => !v);
    this.deviceDropdownOpen.set(false);
    this.dataSourceDropdownOpen.set(false);
  }

  selectConnection(connection: string) {
    this.activeDashboardConnection.set(connection);
    this.connectionDropdownOpen.set(false);
    this.showDashboardToast(`Connection updated to ${connection}`);
  }

  toggleDataSourceDropdown(event: Event) {
    event.stopPropagation();
    this.dataSourceDropdownOpen.update(v => !v);
    this.deviceDropdownOpen.set(false);
    this.connectionDropdownOpen.set(false);
  }

  selectDataSource(source: string) {
    this.activeDashboardDataSource.set(source);
    this.dataSourceDropdownOpen.set(false);
    this.showDashboardToast(`Data source switched to ${source}`);
  }

  selectSidebarTab(tab: string) {
    this.activeSidebarTab.set(tab);
    // No live telemetry is available; do not claim health, measurements, or sync status.
  }

  toggleUpsMode(event: Event) {
    if (event) event.stopPropagation();
    // UPS mode control requires live device telemetry; not yet available.
  }

  checkWifiStatus(event: Event) {
    if (event) event.stopPropagation();
    // Wi-Fi status requires live device telemetry; not yet available.
  }

  submitAiQuery() {
    // Live telemetry AI assistant requires device monitoring connection; not yet available.
    this.aiResponse.set('Live monitoring data is not available yet. AI telemetry assistance will be enabled when device monitoring is connected.');
  }

  askPresetQuery(query: string) {
    this.aiQuestion.set(query);
    this.submitAiQuery();
  }

  closeAiPopup() {
    this.aiResponse.set('');
  }

  @HostListener('window:popstate')
  onPopState() {
    if (isPlatformBrowser(this.platformId)) {
      this.handleUrlRouting(window.location.pathname);
    }
  }

  onDiscoverFeatures() {
    this.setActiveNav(3);
  }

  scrollToTop() {
    const scroller = document.querySelector('.viewport-wrapper') as HTMLElement;
    if (scroller) {
      // Same eased flow as the navbar links, so the page's own scroll handlers
      // (About zone, nav underline, canvas) cooperate and it always reaches Home.
      this.navigationRequestId++;
      this.isNavClickScrolling.set(true);
      const startScroll = scroller.scrollTop;
      const distance = -startScroll;
      const duration = Math.min(2200, Math.max(600, Math.abs(distance) / 4));
      let startTime: number | null = null;
      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateScroll = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const progress = Math.min((timestamp - startTime) / duration, 1);
        scroller.scrollTop = startScroll + distance * easeInOutCubic(progress);
        if (progress < 1) {
          requestAnimationFrame(animateScroll);
        } else {
          scroller.scrollTop = 0;
          this.updateActiveNavIndex(0);
          this.isNavClickScrolling.set(false);
          this.updateCanvasFrame(scroller);
        }
      };
      requestAnimationFrame(animateScroll);
    } else if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // ----- Privacy Policy and Terms of Service pages (/privacy and /terms) -----
  legalPage = signal<'privacy' | 'terms' | null>(null);
  readonly legalUpdated = 'December 2026';

  openLegal(kind: 'privacy' | 'terms') {
    this.isLoginModalOpen.set(false);
    this.legalPage.set(kind);
    if (isPlatformBrowser(this.platformId)) {
      const target = kind === 'privacy' ? '/privacy' : '/terms';
      if (this.normalizePath(window.location.pathname) !== target) {
        window.history.pushState({ page: kind }, '', target);
      }
    }
  }

  closeLegal() {
    this.legalPage.set(null);
    if (isPlatformBrowser(this.platformId)) {
      const here = this.normalizePath(window.location.pathname);
      if (here === '/privacy' || here === '/terms') {
        window.history.replaceState({ page: 'home' }, '', '/');
      }
    }
  }

  // ----- Sign in with Google -----
  private static readonly GOOGLE_CLIENT_ID =
    '928803669581-f4ue0r042inbfalsb12l7dpj5qnv3f4r.apps.googleusercontent.com';
  private googleScript: Promise<void> | null = null;
  private googleStarted = false;
  private readonly zone = inject(NgZone);

  private loadGoogleScript(): Promise<void> {
    if (!this.googleScript) {
      this.googleScript = new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => {
          this.googleScript = null; // allow another try next time
          reject(new Error('Google sign-in could not be loaded'));
        };
        document.head.appendChild(script);
      });
    }
    return this.googleScript;
  }

  private setupGoogleButton() {
    const slot = document.getElementById('google-gis-slot');
    if (!slot) return;

    this.loadGoogleScript().then(() => {
      const google = (window as any).google;
      if (!google?.accounts?.id) return;

      if (!this.googleStarted) {
        google.accounts.id.initialize({
          client_id: App.GOOGLE_CLIENT_ID,
          callback: (response: { credential?: string }) =>
            this.zone.run(() => this.onGoogleCredential(response?.credential)),
        });
        this.googleStarted = true;
      }

      slot.innerHTML = '';
      const width = Math.min(400, Math.max(200, Math.round(slot.parentElement?.clientWidth || 300)));
      google.accounts.id.renderButton(slot, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'pill', width,
      });
    }).catch(() => { /* offline: the normal email login still works */ });
  }

  private onGoogleCredential(credential?: string) {
    if (!credential) return;

    this.isSubmitting.set(true);
    this.authError.set('');
    this.authSuccess.set('');

    this.authService.googleLogin(credential).subscribe({
      next: (response) => {
        this.isUserLoggedIn.set(true);
        this.clearDashboardAndGateState();
        this.isSubmitting.set(false);
        this.authSuccess.set(response.message || 'Login successful.');
        this.loginPassword.set('');
        this.closeLoginModal();
        this.redirectToHome();
      },
      error: (error: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.authError.set(
          error.status === 401
            ? 'Google sign-in failed. Administrator accounts must use email and password.'
            : 'Google sign-in could not be completed. Please try again.'
        );
      }
    });
  }

  openLoginModal(isSignUp: boolean = false) {
    this.clearErrors();
    this.isSignUpMode.set(isSignUp);
    this.isLoginModalOpen.set(true);


  }

  openSignUpModal() {
    this.openLoginModal(true);
  }

  openForgotPassword() {
    this.clearErrors();
    this.forgotEmail.set(this.loginEmail());
    this.forgotEmailError.set('');
    this.forgotSuccess.set('');
    this.isLoginModalOpen.set(false);
    this.isForgotPasswordOpen.set(true);
    if (isPlatformBrowser(this.platformId) && this.normalizePath(window.location.pathname) !== '/forgot-password') {
      window.history.pushState({ page: 'forgot-password' }, '', '/forgot-password');
    }
  }

  closeForgotPassword(backToLogin: boolean = false) {
    this.isForgotPasswordOpen.set(false);
    this.forgotEmailError.set('');
    this.forgotSuccess.set('');
    if (isPlatformBrowser(this.platformId) && this.normalizePath(window.location.pathname) === '/forgot-password') {
      window.history.pushState({ page: 'home' }, '', '/');
    }
    if (backToLogin) {
      this.openLoginModal(false);
    }
  }

  onForgotSubmit(event: Event) {
    event.preventDefault();
    const email = this.forgotEmail().trim();
    this.forgotSuccess.set('');
    if (!email) {
      this.forgotEmailError.set('Email is required');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.forgotEmailError.set('Enter a valid email address');
      return;
    }
    this.forgotEmailError.set('');
    this.isForgotSubmitting.set(true);
    this.passwordResetService.requestCode(email.toLowerCase()).subscribe({
      next: (res) => {
        this.isForgotSubmitting.set(false);
        this.openResetPassword();
        this.resetSuccess.set(res?.message || 'If an account exists for this email, a reset code has been sent.');
      },
      error: (err: HttpErrorResponse) => {
        this.isForgotSubmitting.set(false);
        this.forgotEmailError.set(
          err.error?.errors?.email || this.extractErrorMessage(err, 'Unable to send reset code. Please try again.')
        );
      }
    });
  }

  openResetPassword() {
    this.resetCode.set('');
    this.resetNewPassword.set('');
    this.resetConfirmPassword.set('');
    this.resetError.set('');
    this.resetSuccess.set('');
    this.isForgotPasswordOpen.set(false);
    this.isResetPasswordOpen.set(true);
    if (isPlatformBrowser(this.platformId) && this.normalizePath(window.location.pathname) !== '/reset-password') {
      window.history.pushState({ page: 'reset-password' }, '', '/reset-password');
    }
  }

  closeResetPassword(backToLogin: boolean = false) {
    this.isResetPasswordOpen.set(false);
    this.resetNewPassword.set('');
    this.resetConfirmPassword.set('');
    this.resetError.set('');
    this.resetSuccess.set('');
    if (isPlatformBrowser(this.platformId) && this.normalizePath(window.location.pathname) === '/reset-password') {
      window.history.pushState({ page: 'home' }, '', '/');
    }
    if (backToLogin) {
      this.openLoginModal(false);
    }
  }

  onResetSubmit(event: Event) {
    event.preventDefault();
    this.resetSuccess.set('');
    const code = this.resetCode().trim();
    const pw = this.resetNewPassword();
    if (!/^\d{6}$/.test(code)) {
      this.resetError.set('Enter the 6-digit code sent to your email');
      return;
    }
    // Same rules as registration (checked again by the backend).
    if (pw.length < 8 || pw.length > 72 || !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s])\S+$/.test(pw)) {
      this.resetError.set('Password must be 8-72 characters with an uppercase letter, a lowercase letter, a digit and a special character');
      return;
    }
    if (pw !== this.resetConfirmPassword()) {
      this.resetError.set('Passwords do not match');
      return;
    }
    this.resetError.set('');
    this.isResetSubmitting.set(true);
    this.passwordResetService.resetPassword({
      email: this.forgotEmail().trim().toLowerCase(),
      code,
      password: pw,
      confirmPassword: this.resetConfirmPassword()
    }).subscribe({
      next: (res) => {
        this.isResetSubmitting.set(false);
        this.resetCode.set('');
        this.resetNewPassword.set('');
        this.resetConfirmPassword.set('');
        this.resetSuccess.set(res?.message || 'Your password has been reset. You can now log in.');
      },
      error: (err: HttpErrorResponse) => {
        this.isResetSubmitting.set(false);
        const errors = err.error?.errors;
        this.resetError.set(
          errors?.code || errors?.password || errors?.email ||
          this.extractErrorMessage(err, 'Unable to reset password. Please try again.')
        );
      }
    });
  }

  closeLoginModal() {
    this.isLoginModalOpen.set(false);
    this.clearErrors();
  }

  toggleProfileDropdown(event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    this.showProfileDropdown.update(v => !v);
  }

  closeProfileDropdown() {
    this.showProfileDropdown.set(false);
  }

  onLogout() {
    this.isUserLoggedIn.set(false);
    this.closeProfileDropdown();
    this.clearDashboardAndGateState();
    this.redirectToHome();

    this.authService.logout().subscribe({
      error: () => {
        // AuthService already cleared the local session.
        // A late response must not change a newer login or navigation.
      }
    });
  }

  redirectToHome() {
    this.navigationRequestId++;
    this.isAuthVerifying.set(false);
    this.isDashboardOpen.set(false);
    this.isDeviceAuthModalOpen.set(false);
    this.setActiveNav(0);
    this.isNavbarHidden.set(false);
    if (isPlatformBrowser(this.platformId)) {
      const scroller = document.querySelector('.viewport-wrapper') as HTMLElement;
      if (scroller && typeof scroller.scrollTo === 'function') {
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.showProfileDropdown()) {
      const target = event.target as Node;
      if (this.profileContainerRef?.nativeElement && !this.profileContainerRef.nativeElement.contains(target)) {
        this.closeProfileDropdown();
      }
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey() {
    if (this.isDeviceAuthModalOpen()) {
      this.closeDeviceAuthModal();
      return;
    }
    if (this.isDashboardOpen()) {
      if (this.deviceDropdownOpen() || this.connectionDropdownOpen() || this.dataSourceDropdownOpen() || this.aiResponse()) {
        this.deviceDropdownOpen.set(false);
        this.connectionDropdownOpen.set(false);
        this.dataSourceDropdownOpen.set(false);
        this.aiResponse.set('');
      } else {
        this.closeDashboard();
      }
      return;
    }
    if (this.showProfileDropdown()) {
      this.closeProfileDropdown();
    }
    if (this.isLoginModalOpen()) {
      this.closeLoginModal();
    }
  }

  togglePasswordVisibility() {
    this.showPassword.update(v => !v);
  }

  toggleAuthMode() {
    this.isSignUpMode.update(v => !v);
    this.clearErrors();
  }

  clearErrors() {
    this.emailError.set('');
    this.passwordError.set('');
    this.nameError.set('');
    this.confirmPasswordError.set('');
  }


  onLoginSubmit(event?: Event) {
    if (event) {
      event.preventDefault();
    }
    this.clearErrors();

    let hasError = false;

    if (this.isSignUpMode()) {
      // Signup validation
      if (!this.loginName().trim()) {
        this.nameError.set('Name is required');
        hasError = true;
      }

      if (!this.loginEmail().trim()) {
        this.emailError.set('Email is required');
        hasError = true;
      } else if (!this.loginEmail().includes('@')) {
        this.emailError.set('Please enter a valid email address');
        hasError = true;
      }

      if (!this.loginPassword()) {
        this.passwordError.set('Password is required');
        hasError = true;
      }

      if (this.loginPassword() !== this.loginConfirmPassword()) {
        this.confirmPasswordError.set('Passwords do not match');
        hasError = true;
      }

      if (hasError) return;

      // Connect Signup to the Spring Boot backend
      this.isSubmitting.set(true);
      this.authError.set('');
      this.authSuccess.set('');

      this.authService.register({
        name: this.loginName().trim(),
        email: this.loginEmail().trim().toLowerCase(),
        password: this.loginPassword(),
        confirmPassword: this.loginConfirmPassword()
      }).subscribe({


        next: (response) => {
          this.isSubmitting.set(false);

          // Clear Signup fields after successful registration.
          this.loginName.set('');
          this.loginEmail.set('');
          this.loginPassword.set('');
          this.loginConfirmPassword.set('');

          // Switch from Signup mode to Login mode.
          this.isSignUpMode.set(false);

          // Clear previous validation errors.
          this.clearErrors();

          // Show registration success message.
          this.authSuccess.set(
            response.message ||
            'Registration successful. You can now log in.'
          );
        },

        error: (error: HttpErrorResponse) => {
          this.isSubmitting.set(false);

          const body = error.error;
          const errors = body?.errors;

          if (errors?.name) {
            this.nameError.set(errors.name);
          }

          if (errors?.email) {
            this.emailError.set(errors.email);
          }

          if (errors?.password) {
            this.passwordError.set(errors.password);
          }

          if (errors?.confirmPassword) {
            this.confirmPasswordError.set(errors.confirmPassword);
          }

          this.authError.set(
            errors
              ? ''
              : body?.message || 'Registration failed. Please try again.'
          );
        }
      });

    } else {
      // Login validation
      if (!this.loginEmail().trim()) {
        this.emailError.set('Email is required');
        hasError = true;
      } else if (!this.loginEmail().includes('@')) {
        this.emailError.set('Please enter a valid email address');
        hasError = true;
      }

      if (!this.loginPassword()) {
        this.passwordError.set('Password is required');
        hasError = true;
      }

      if (hasError) return;

      // Connect Login to the Spring Boot backend
      this.isSubmitting.set(true);
      this.authError.set('');
      this.authSuccess.set('');

      this.authService.login({
        email: this.loginEmail().trim().toLowerCase(),
        password: this.loginPassword()
      }).subscribe({
        next: (response) => {
          this.isUserLoggedIn.set(true);
          this.clearDashboardAndGateState();
          this.isSubmitting.set(false);
          this.authSuccess.set(response.message || 'Login successful.');
          this.loginPassword.set('');

          // Close the Login modal after successful login.
          this.closeLoginModal();

          // Return to the Home page.
          this.redirectToHome();
        },
        error: (error: HttpErrorResponse) => {
          this.isSubmitting.set(false);

          const body = error.error;
          const errors = body?.errors;

          if (errors?.email) {
            this.emailError.set(errors.email);
          }

          if (errors?.password) {
            this.passwordError.set(errors.password);
          }

          this.authError.set(
            errors
              ? ''
              : body?.message || 'Login failed. Please try again.'
          );
        }
      });
    }
  }

  // Transition state when navigating via navbar click (locks active link & bypasses canvas scrub)
  isNavClickScrolling = signal<boolean>(false);

  // Scroll animation frames
  private readonly TOTAL_FRAMES = 240;
  private frames: HTMLImageElement[] = [];
  private currentFrame = 0;
  private animationFrameId: number | null = null;
  private resizeListener: (() => void) | null = null;
  private smoothWheel: SmoothWheelHandle | null = null;

  // About Us text overlay signals (driven by scroll progress)
  aboutTextOpacity = signal<number>(1);
  aboutTextTranslateY = signal<number>(0);
  aboutTextScale = signal<number>(1);

  // Avatars list
  avatars = [
    { src: 'assets/user1.jpg', name: 'Alex M.' },
    { src: 'assets/user2.jpg', name: 'Sarah K.' },
    { src: 'assets/user3.jpg', name: 'Elena R.' },
    { src: 'assets/user4.jpg', name: 'Maya L.' },
    { src: 'assets/user5.jpg', name: 'Jessica T.' }
  ];

  // Hykon India Ltd Branches & Units in India
  hykonBranches: HykonBranch[] = [
    {
      id: 'kochi-kinfra',
      unitName: 'Hykon India Ltd - Kochi Unit',
      place: 'Kakkanad Kinfra',
      state: 'Kochi, Kerala',
      address: 'Kinfra Export Promotion Industrial Park, Kakkanad, Kochi - 682030',
      phone: '+91 484 241 3300',
      status: 'Active Unit'
    },
    {
      id: 'hq-thrissur',
      unitName: 'Hykon India Ltd - Headquarters',
      place: 'East Fort',
      state: 'Thrissur, Kerala',
      address: 'Hykon Tower, East Fort, Thrissur - 680005',
      phone: '+91 487 244 1414',
      isHeadquarters: true,
      status: 'Headquarters'
    },
    {
      id: 'bengaluru-unit',
      unitName: 'Hykon India Ltd - Bengaluru Branch',
      place: 'Indiranagar',
      state: 'Bengaluru, Karnataka',
      address: '#102, 100 Feet Road, Indiranagar, Bengaluru - 560038',
      phone: '+91 80 2520 8900',
      status: 'Active Branch'
    },
    {
      id: 'chennai-unit',
      unitName: 'Hykon India Ltd - Chennai Branch',
      place: 'Guindy Mount Road',
      state: 'Chennai, Tamil Nadu',
      address: 'Old No. 120, Mount Road, Guindy, Chennai - 600032',
      phone: '+91 44 2234 5020',
      status: 'Active Branch'
    },
    {
      id: 'coimbatore-unit',
      unitName: 'Hykon India Ltd - Coimbatore Unit',
      place: 'Peelamedu',
      state: 'Coimbatore, Tamil Nadu',
      address: '1432, Avinashi Road, Peelamedu, Coimbatore - 641004',
      phone: '+91 422 257 8890',
      status: 'Active Unit'
    },
    {
      id: 'trivandrum-unit',
      unitName: 'Hykon India Ltd - Trivandrum Branch',
      place: 'Pattom',
      state: 'Trivandrum, Kerala',
      address: 'TC 4/1250, Kowdiar Road, Pattom, Trivandrum - 695004',
      phone: '+91 471 244 8833',
      status: 'Active Branch'
    },
    {
      id: 'hyderabad-unit',
      unitName: 'Hykon India Ltd - Hyderabad Branch',
      place: 'Jubilee Hills',
      state: 'Hyderabad, Telangana',
      address: 'Plot No. 44, Cyber Hills, Jubilee Hills, Hyderabad - 500033',
      phone: '+91 40 2355 7711',
      status: 'Active Branch'
    }
  ];

  selectedBranchId = signal<string>('kochi-kinfra');
  showBranchDropdown = signal<boolean>(false);

  // Side boxes pop-up animation state on scroll
  boxesVisible = signal<boolean>(false);

  // Hero Title interactive motion signals
  titleMouseX = signal<number>(0);
  titleMouseY = signal<number>(0);
  titleTiltX = signal<number>(0);
  titleTiltY = signal<number>(0);

  onHeroTitleMouseMove(event: MouseEvent) {
    const target = event.currentTarget as HTMLElement;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const tiltY = ((x - centerX) / centerX) * 5;
    const tiltX = -((y - centerY) / centerY) * 4;

    this.titleMouseX.set(Math.round(x));
    this.titleMouseY.set(Math.round(y));
    this.titleTiltX.set(Number(tiltX.toFixed(2)));
    this.titleTiltY.set(Number(tiltY.toFixed(2)));
  }

  onHeroTitleMouseLeave() {
    this.titleTiltX.set(0);
    this.titleTiltY.set(0);
  }

  selectedBranch = computed(() =>
    this.hykonBranches.find(b => b.id === this.selectedBranchId()) || this.hykonBranches[0]
  );

  @HostListener('window:scroll', [])
  onWindowScroll() {
    this.checkScrollPosition();
  }

  onElementScroll(event: Event) {
    const target = event.target as HTMLElement;
    if (target && target.scrollTop > 30) {
      this.boxesVisible.set(true);
    }

    // Hide navbar once the user has scrolled past the home hero section
    const homeEl = document.querySelector('.home-hero-section') as HTMLElement;
    const homeHeight = homeEl ? homeEl.offsetHeight : (target.clientHeight || window.innerHeight);
    this.isNavbarHidden.set(target.scrollTop >= homeHeight * 0.6);

    // Only update active nav link on manual mouse scroll (not during nav click animation)
    if (!this.isNavClickScrolling()) {
      const scrollTop = target.scrollTop;
      const aboutEl = document.getElementById('about-section');
      const productEl = document.getElementById('product-section');
      const featuresEl = document.getElementById('features-section');
      const contactEl = document.getElementById('contact-section');

      const viewH = target.clientHeight || window.innerHeight;
      const aboutTop = aboutEl ? aboutEl.offsetTop : viewH;
      const productTop = productEl ? productEl.offsetTop : viewH * 2;
      const featuresTop = featuresEl ? featuresEl.offsetTop : viewH * 3;
      const contactTop = contactEl ? contactEl.offsetTop : viewH * 4;

      let activeIndex = 0;
      if (scrollTop >= contactTop - viewH * 0.4) {
        activeIndex = 4; // Contact
      } else if (scrollTop >= featuresTop - viewH * 0.4) {
        activeIndex = 3; // Features
      } else if (scrollTop >= productTop - viewH * 0.4) {
        activeIndex = 2; // Products
      } else if (scrollTop >= aboutTop - viewH * 0.4) {
        activeIndex = 1; // About
      } else {
        activeIndex = 0; // Home
      }

      this.updateActiveNavIndex(activeIndex);
      this.updateCanvasFrame(target);
    }
  }

  private updateActiveNavIndex(index: number) {
    const current = this.navLinks();
    if (current[index] && !current[index].active) {
      this.navLinks.update(links =>
        links.map((link, i) => ({ ...link, active: i === index }))
      );
    }
  }

  checkScrollPosition() {
    const scrollPos = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    if (scrollPos > 30) {
      this.boxesVisible.set(true);
    }
  }

  // ---- Scroll-driven Canvas Animation ----

  ngAfterViewInit() {
    if (isPlatformBrowser(this.platformId)) {
      try {
        if (!this.isUserLoggedIn() && (window.location.pathname === '/' || window.location.pathname === '')) {
          window.localStorage.removeItem('hykon_auth_session');
        }
      } catch {}

      this.preloadFrames();
      this.updateFeaturesScale();
      this.updateDashboardScale();
      this.initInfinityParticleSystem();

      this.handleUrlRouting(window.location.pathname);

      // Smooth resizing: do the work at most once per frame, and pause CSS transitions
      // while the window is being dragged so layout changes don't "shiver".
      let resizeRaf = 0;
      let resizeIdleTimer: ReturnType<typeof setTimeout> | null = null;
      this.resizeListener = () => {
        document.documentElement.classList.add('is-resizing');
        if (resizeIdleTimer) clearTimeout(resizeIdleTimer);
        resizeIdleTimer = setTimeout(() => document.documentElement.classList.remove('is-resizing'), 150);
        if (resizeRaf) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = 0;
          this.drawFrame(this.currentFrame);
          this.updateFeaturesScale();
          this.updateDashboardScale();
        });
      };
      window.addEventListener('resize', this.resizeListener);

      // Eased wheel/trackpad scrolling for the main page scroller (scrollTop stays the source of truth).
      const mainScroller = document.querySelector('.viewport-wrapper') as HTMLElement | null;
      if (mainScroller) {
        this.smoothWheel = enableSmoothWheel(mainScroller, 0.09, (top) => this.aboutZoneSpeed(mainScroller, top));
      }
    }
  }

  updateFeaturesScale() {
    if (!isPlatformBrowser(this.platformId)) return;
    const container = document.getElementById('features-section');
    if (container) {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const scale = Math.min(w / 1376, h / 768);
      document.documentElement.style.setProperty('--features-scale', String(scale));
    }
  }

  ngOnDestroy() {
    this.telemetry.stop();
    this.navigationRequestId++;
    this.isAuthVerifying.set(false);
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
    if (this.resizeListener) {
      window.removeEventListener('resize', this.resizeListener);
    }
    this.smoothWheel?.destroy();
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.destroyInfinityParticleSystem();
  }

  /**
   * Wheel-speed multiplier for the About page: slower when entering and when leaving it, so the
   * hand-off to the neighbouring pages is not rushed. Normal speed (1) everywhere else, with a
   * gradual ramp at the edges of each zone so there is no sudden change in feel.
   */
  private aboutZoneSpeed(scroller: HTMLElement, scrollTop: number): number {
    const about = document.getElementById('about-section');
    if (!about) return 1;
    const vh = scroller.clientHeight || window.innerHeight;
    const start = about.offsetTop;
    const end = start + about.offsetHeight;
    const SLOW = 0.45;

    // distance (in px) from the nearest boundary the user is passing through
    const enterD = Math.abs(scrollTop - start);
    const exitD = Math.abs(scrollTop - (end - vh));
    const zone = vh * 0.9;
    const d = Math.min(enterD, exitD);
    if (d >= zone) return 1;
    const t = d / zone; // 0 at the boundary .. 1 at the zone edge
    return SLOW + (1 - SLOW) * t * t;
  }

  private preloadFrames() {
    let loaded = 0;
    for (let i = 1; i <= this.TOTAL_FRAMES; i++) {
      const img = new Image();
      const num = String(i).padStart(3, '0');
      img.src = `assets/ezgif-frame-${num}.jpg`;
      img.onload = () => {
        loaded++;
        if (loaded === 1) {
          this.drawFrame(0);
        }
      };
      this.frames[i - 1] = img;
    }
  }

  private drawFrame(index: number) {
    if (!this.aboutCanvasRef) return;
    const canvas = this.aboutCanvasRef.nativeElement;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    const img = this.frames[index];
    if (!img || !img.complete || img.naturalWidth === 0) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    // Always re-apply the scale: browser zoom / moving between screens changes the pixel ratio
    // without changing the canvas pixel size, which left a stale scale (picture drawn too small).
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.imageSmoothingEnabled = true;
    (ctx as any).imageSmoothingQuality = 'high';

    const cssW = rect.width;
    const cssH = rect.height;
    // Wide screens (laptop): fill the screen. Upright phones/tablets: "fill" cut the picture to a narrow slice and
    // only a finger of the robot hand showed, so fit the whole picture across the width instead (both hands visible).
    const upright = cssH > cssW;
    const scale = upright
      ? cssW / img.naturalWidth
      : Math.max(cssW / img.naturalWidth, cssH / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const ox = (cssW - drawW) / 2;
    const oy = (cssH - drawH) / 2;

    ctx.fillStyle = '#020610';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.drawImage(img, ox, oy, drawW, drawH);

    if (upright) {
      // Soft top and bottom edge so the picture melts into the dark page instead of showing a hard band
      const fade = drawH * 0.22;
      const top = ctx.createLinearGradient(0, oy, 0, oy + fade);
      top.addColorStop(0, '#020610');
      top.addColorStop(1, 'rgba(2, 6, 16, 0)');
      ctx.fillStyle = top;
      ctx.fillRect(0, oy, cssW, fade);
      const bottom = ctx.createLinearGradient(0, oy + drawH - fade, 0, oy + drawH);
      bottom.addColorStop(0, 'rgba(2, 6, 16, 0)');
      bottom.addColorStop(1, '#020610');
      ctx.fillStyle = bottom;
      ctx.fillRect(0, oy + drawH - fade, cssW, fade);
    }
  }

  private updateCanvasFrame(scroller: HTMLElement) {
    if (!isPlatformBrowser(this.platformId)) return;
    if (this.isNavClickScrolling()) return;
    const section = document.getElementById('about-section');
    if (!section) return;

    const sectionTop = section.offsetTop;
    const sectionHeight = section.scrollHeight;
    const viewH = scroller.clientHeight;
    const scrollTop = scroller.scrollTop;

    const start = sectionTop;
    const end = sectionTop + sectionHeight - viewH;
    const progress = Math.min(Math.max((scrollTop - start) / (end - start), 0), 1);

    // REVERSED: start at last frame (hands close + text visible) and play backwards
    // so scrolling DOWN moves hands apart and fades text out.
    const reversedProgress = 1 - progress;
    const frameIndex = Math.min(
      Math.floor(reversedProgress * (this.TOTAL_FRAMES - 1)),
      this.TOTAL_FRAMES - 1
    );

    if (frameIndex !== this.currentFrame) {
      this.currentFrame = frameIndex;
      if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = requestAnimationFrame(() => this.drawFrame(frameIndex));
    }

    // REVERSED text overlay:
    // Text is FULLY visible at scroll start (progress=0) and fades OUT as user scrolls down.
    const TEXT_VISIBLE_END = 0.30;  // text starts fading at 30% scroll
    const TEXT_FADE_END = 0.50;  // text fully gone by 50% scroll

    let opacity = 0;
    let translateY = 0;
    let scale = 1;

    if (progress < TEXT_VISIBLE_END) {
      // Fully visible at the start
      opacity = 1;
      translateY = 0;
      scale = 1;
    } else if (progress <= TEXT_FADE_END) {
      const t = (progress - TEXT_VISIBLE_END) / (TEXT_FADE_END - TEXT_VISIBLE_END);
      const ease = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
      opacity = 1 - ease;
      translateY = -30 * ease;
      scale = 1 - 0.06 * ease;
    } else {
      opacity = 0;
      translateY = -30;
      scale = 0.94;
    }

    this.aboutTextOpacity.set(Math.max(0, Math.min(1, opacity)));
    this.aboutTextTranslateY.set(translateY);
    this.aboutTextScale.set(scale);
  }

  setActiveNav(index: number) {
    this.navigationRequestId++;
    this.isAuthVerifying.set(false);
    // Lock underline immediately to clicked nav item
    this.updateActiveNavIndex(index);

    const scroller = document.querySelector('.viewport-wrapper') as HTMLElement;
    if (!scroller) return;

    if (index === 2) {
      // Products clicked: smooth flow to Products section
      this.isNavClickScrolling.set(true);

      const productEl = document.getElementById('product-section');
      if (!productEl) return;

      const startScroll = scroller.scrollTop;
      const targetScroll = productEl.offsetTop;
      const distance = targetScroll - startScroll;
      const duration = 2200;
      let startTime: number | null = null;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateScroll = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeInOutCubic(progress);

        scroller.scrollTop = startScroll + distance * easedProgress;

        if (progress < 1) {
          requestAnimationFrame(animateScroll);
        } else {
          // Finished flow, lock active link to Products
          this.updateActiveNavIndex(2);
          this.isNavClickScrolling.set(false);
          this.updateCanvasFrame(scroller);
        }
      };

      requestAnimationFrame(animateScroll);
      return;
    } else if (index === 3) {
      // Features clicked: smooth flow to Features section
      this.isNavClickScrolling.set(true);

      const featuresEl = document.getElementById('features-section');
      if (!featuresEl) return;

      const startScroll = scroller.scrollTop;
      const targetScroll = featuresEl.offsetTop;
      const distance = targetScroll - startScroll;
      const duration = 2200;
      let startTime: number | null = null;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateScroll = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeInOutCubic(progress);

        scroller.scrollTop = startScroll + distance * easedProgress;

        if (progress < 1) {
          requestAnimationFrame(animateScroll);
        } else {
          // Finished flow, lock active link to Features
          this.updateActiveNavIndex(3);
          this.isNavClickScrolling.set(false);
          this.updateCanvasFrame(scroller);
        }
      };

      requestAnimationFrame(animateScroll);
      return;
    }

    if (index === 0) {
      // Home clicked
      this.isNavClickScrolling.set(true);
      const startScroll = scroller.scrollTop;
      const targetScroll = 0;
      const distance = targetScroll - startScroll;
      const duration = 2200;
      let startTime: number | null = null;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateScroll = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeInOutCubic(progress);

        scroller.scrollTop = startScroll + distance * easedProgress;

        if (progress < 1) {
          requestAnimationFrame(animateScroll);
        } else {
          this.updateActiveNavIndex(0);
          this.isNavClickScrolling.set(false);
          this.updateCanvasFrame(scroller);
        }
      };

      requestAnimationFrame(animateScroll);
    } else if (index === 1) {
      // About clicked
      const aboutEl = document.getElementById('about-section');
      if (!aboutEl) return;

      // Ensure About Us text and initial canvas frame are processed immediately when clicked
      this.aboutTextOpacity.set(1);
      this.aboutTextTranslateY.set(0);
      this.aboutTextScale.set(1);
      if (this.TOTAL_FRAMES > 0) {
        this.currentFrame = this.TOTAL_FRAMES - 1;
        this.drawFrame(this.TOTAL_FRAMES - 1);
      }

      this.isNavClickScrolling.set(true);
      const startScroll = scroller.scrollTop;
      const targetScroll = aboutEl.offsetTop;
      const distance = targetScroll - startScroll;
      const duration = 2200;
      let startTime: number | null = null;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateScroll = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeInOutCubic(progress);

        scroller.scrollTop = startScroll + distance * easedProgress;

        if (progress < 1) {
          requestAnimationFrame(animateScroll);
        } else {
          this.updateActiveNavIndex(1);
          this.isNavClickScrolling.set(false);
          this.updateCanvasFrame(scroller);
        }
      };

      requestAnimationFrame(animateScroll);
    } else if (index === 4) {
      // Contact clicked: smooth scroll to Contact section
      const contactEl = document.getElementById('contact-section');
      if (!contactEl) return;

      this.isNavClickScrolling.set(true);
      const startScroll = scroller.scrollTop;
      const targetScroll = contactEl.offsetTop;
      const distance = targetScroll - startScroll;
      const duration = 2200;
      let startTime: number | null = null;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const animateScroll = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeInOutCubic(progress);

        scroller.scrollTop = startScroll + distance * easedProgress;

        if (progress < 1) {
          requestAnimationFrame(animateScroll);
        } else {
          this.updateActiveNavIndex(4);
          this.isNavClickScrolling.set(false);
          this.updateCanvasFrame(scroller);
        }
      };

      requestAnimationFrame(animateScroll);
    }
  }

  onExploreFeatures() {
    this.setActiveNav(3);
  }

  toggleBranchDropdown() {
    this.showBranchDropdown.update(v => !v);
  }

  selectBranch(id: string) {
    this.selectedBranchId.set(id);
    this.showBranchDropdown.set(false);
  }

  onContactBranch() {
    const branch = this.selectedBranch();
    alert(`Connecting to ${branch.unitName} (${branch.place})...`);
  }

  onContactSubmit(event: Event) {
    event.preventDefault();
    if (this.contactSubmitting()) return;

    this.contactSubmitAttempted.set(true);
    if (Object.values(this.contactFieldErrors()).some(e => !!e)) {
      this.contactSubmitSuccess.set('');
      this.contactSubmitError.set('Please correct the highlighted fields and try again.');
      return;
    }

    this.contactSubmitting.set(true);
    this.contactSubmitError.set('');
    this.contactSubmitSuccess.set('');

    this.managementService.sendEnquiry({
      firstName: this.contactFirstName().trim(),
      lastName: this.contactLastName().trim(),
      email: this.contactEmail().trim(),
      phone: this.contactPhone().trim(),
      message: this.contactMessage().trim()
    }).subscribe({
      next: (res) => {
        this.contactSubmitting.set(false);
        this.contactSubmitSuccess.set(res?.message || 'Thank you! Your message has been sent.');
        this.contactFirstName.set('');
        this.contactLastName.set('');
        this.contactEmail.set('');
        this.contactPhone.set('');
        this.contactMessage.set('');
        this.contactTouched.set({});
        this.contactSubmitAttempted.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.contactSubmitting.set(false);
        this.contactSubmitError.set(
          err.status === 429
            ? 'You have sent several messages recently. Please try again later.'
            : this.extractErrorMessage(err, 'Your message could not be sent. Please try again in a moment.'));
      }
    });
  }

  // ---- Website enquiries (HYKON administrator, Accounts page) ----
  enquiries = signal<ContactEnquiry[]>([]);
  enquiriesError = signal('');
  isEnquiriesLoading = signal(false);

  loadEnquiries() {
    if (this.currentRole() !== 'HYKON_ADMIN') return;
    this.isEnquiriesLoading.set(true);
    this.enquiriesError.set('');
    this.managementService.listEnquiries(0, 50).subscribe({
      next: (res) => {
        this.isEnquiriesLoading.set(false);
        this.enquiries.set(res.data?.content ?? []);
      },
      error: (err: HttpErrorResponse) => {
        this.isEnquiriesLoading.set(false);
        this.enquiriesError.set(this.extractErrorMessage(err, 'Could not load the enquiries.'));
      }
    });
  }

  markEnquiryHandled(enquiry: ContactEnquiry) {
    this.managementService.markEnquiryHandled(enquiry.id).subscribe({
      next: (res) => {
        this.enquiries.update(list => list.map(e => (e.id === enquiry.id ? res.data : e)));
      },
      error: (err: HttpErrorResponse) => {
        this.enquiriesError.set(this.extractErrorMessage(err, 'Could not update the enquiry.'));
      }
    });
  }

  newEnquiryCount(): number {
    return this.enquiries().filter(e => e.status === 'NEW').length;
  }

  // =========================================================================
  // INFINITY NATURAL STRAND & PARTICLE ENGINE (16:9)
  // Preserves 100% visual fidelity of 'a page after the features page.png'
  // with natural organic strand flexing, line rippling, and spreading particles.
  // =========================================================================

  private infinityGl: WebGLRenderingContext | null = null;
  private infinity2dCtx: CanvasRenderingContext2D | null = null;
  private infinityImage: HTMLImageElement | null = null;
  private infinityTexture: WebGLTexture | null = null;
  private infinityProgram: WebGLProgram | null = null;
  private infinityQuadBuffer: WebGLBuffer | null = null;

  // Mask grid to detect if mouse is over the blue infinity strands
  private infinityMaskCols = 160;
  private infinityMaskRows = 90;
  private infinitySymbolMask: Uint8Array = new Uint8Array(0);

  // Impulse wave system for natural strand flexing & line movement
  private readonly MAX_IMPULSES = 16;
  private infinityImpulses: {
    x: number;
    y: number;
    dirX: number;
    dirY: number;
    radius: number;
    age: number;
    life: number;
  }[] = [];
  private infinityNextImpulseIdx = 0;

  // Floating strand spark particles
  private infinitySparkParticles: {
    normX: number;
    normY: number;
    ox: number;
    oy: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    alpha: number;
    active: boolean;
  }[] = [];

  private infinityCanvasWidth = 0;
  private infinityCanvasHeight = 0;
  private infinityAnimId: number | null = null;
  private infinityResizeObserver: ResizeObserver | null = null;
  private infinityMouseInside = false;
  private infinityMouseNormX = -1;
  private infinityMouseNormY = -1;
  private infinityPrevMouseNormX = -1;
  private infinityPrevMouseNormY = -1;
  private infinityMouseVx = 0;
  private infinityMouseVy = 0;
  private infinityLastFrameTime = 0;
  private prefersReducedMotion = false;
  private infinityReducedMotionQuery?: MediaQueryList;
  private infinityMediaListener?: (e: MediaQueryListEvent) => void;

  private initInfinityParticleSystem() {
    if (!isPlatformBrowser(this.platformId)) return;

    if (window.matchMedia) {
      this.infinityReducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.prefersReducedMotion = this.infinityReducedMotionQuery.matches;
      this.infinityMediaListener = (e: MediaQueryListEvent) => {
        this.prefersReducedMotion = e.matches;
      };
      this.infinityReducedMotionQuery.addEventListener('change', this.infinityMediaListener);
    }

    // Initialize circular impulse pool
    for (let i = 0; i < this.MAX_IMPULSES; i++) {
      this.infinityImpulses.push({
        x: 0,
        y: 0,
        dirX: 0,
        dirY: 0,
        radius: 0.16,
        age: 999,
        life: 0
      });
    }

    const img = new Image();
    img.src = encodeURI('assets/a page after the features page.png');
    img.onload = () => {
      this.infinityImage = img;
      this.setupNaturalStrandEngine(img);
    };
    img.onerror = () => {
      const fallback = new Image();
      fallback.src = 'assets/a%20page%20after%20the%20features%20page.png';
      fallback.onload = () => {
        this.infinityImage = fallback;
        this.setupNaturalStrandEngine(fallback);
      };
    };
  }

  private setupNaturalStrandEngine(img: HTMLImageElement) {
    if (!this.infinityCanvasRef || !this.infinityContainerRef) return;
    const canvas = this.infinityCanvasRef.nativeElement;
    const container = this.infinityContainerRef.nativeElement;

    // 1. Build mask from the image to pinpoint exact strand/particle areas
    this.buildStrandMask(img);

    // 2. Initialize WebGL for fluid strand line wave dynamics
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, depth: false }) ||
      canvas.getContext('experimental-webgl');

    if (gl) {
      this.infinityGl = gl as WebGLRenderingContext;
      this.initNaturalStrandWebGL(gl as WebGLRenderingContext, img);
    } else {
      this.infinity2dCtx = canvas.getContext('2d');
    }

    const updateDimensions = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);

      if (w === 0 || h === 0) return;

      this.infinityCanvasWidth = w;
      this.infinityCanvasHeight = h;

      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      if (this.infinityGl) {
        this.infinityGl.viewport(0, 0, canvas.width, canvas.height);
      } else if (this.infinity2dCtx) {
        this.infinity2dCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      // Update spark anchor coordinates
      for (let i = 0; i < this.infinitySparkParticles.length; i++) {
        const p = this.infinitySparkParticles[i];
        p.ox = p.normX * w;
        p.oy = p.normY * h;
        if (!p.active) {
          p.x = p.ox;
          p.y = p.oy;
        }
      }

      this.renderNaturalStrandFrame(0.016);
    };

    updateDimensions();

    this.infinityResizeObserver = new ResizeObserver(() => {
      updateDimensions();
    });
    this.infinityResizeObserver.observe(container);

    this.infinityLastFrameTime = performance.now();
    this.startNaturalStrandAnimationLoop();
  }

  private buildStrandMask(img: HTMLImageElement) {
    const cols = this.infinityMaskCols;
    const rows = this.infinityMaskRows;

    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const offCtx = off.getContext('2d', { willReadFrequently: true });
    if (!offCtx) return;

    offCtx.drawImage(img, 0, 0, cols, rows);
    const data = offCtx.getImageData(0, 0, cols, rows).data;

    this.infinitySymbolMask = new Uint8Array(cols * rows);
    const sparks: typeof this.infinitySparkParticles = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = (r * cols + c) * 4;
        const red = data[idx];
        const green = data[idx + 1];
        const blue = data[idx + 2];
        const brightness = red * 0.299 + green * 0.587 + blue * 0.114;

        if (blue > 42 && brightness > 30) {
          this.infinitySymbolMask[r * cols + c] = 1;

          // Collect bright spark nodes along the strands
          if (brightness > 130 && Math.random() < 0.22) {
            sparks.push({
              normX: c / cols,
              normY: r / rows,
              ox: 0,
              oy: 0,
              x: 0,
              y: 0,
              vx: 0,
              vy: 0,
              r: 1.2 + Math.random() * 1.6,
              alpha: 0.65 + Math.random() * 0.35,
              active: false
            });
          }
        } else {
          this.infinitySymbolMask[r * cols + c] = 0;
        }
      }
    }

    this.infinitySparkParticles = sparks;
  }

  private initNaturalStrandWebGL(gl: WebGLRenderingContext, img: HTMLImageElement) {
    // Vertex shader: Full-screen quad passing UV coordinates
    const vsSource = `
      attribute vec2 a_position;
      varying vec2 v_uv;
      void main() {
        v_uv = (a_position + 1.0) * 0.5;
        // Flip Y to match natural texture image orientation
        v_uv.y = 1.0 - v_uv.y;
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    // Fragment shader: Natural strand flexing, line wave oscillation & particle flare
    const fsSource = `
      precision mediump float;
      uniform sampler2D u_image;
      uniform float u_aspect;
      uniform vec2 u_impulsePos[16];
      uniform vec2 u_impulseDir[16];
      uniform float u_impulseRadius[16];
      uniform float u_impulseAge[16];
      uniform float u_impulseLife[16];
      varying vec2 v_uv;

      void main() {
        vec2 totalDisp = vec2(0.0);

        for (int i = 0; i < 16; i++) {
          if (u_impulseLife[i] > 0.0) {
            vec2 d = v_uv - u_impulsePos[i];
            d.x *= u_aspect;
            float dist = length(d);
            float r = u_impulseRadius[i];

            if (dist < r) {
              float normDist = dist / r;
              // Smooth cubic falloff across the strand zone
              float falloff = (1.0 - normDist * normDist);
              falloff = falloff * falloff;

              float age = u_impulseAge[i];
              // Damped harmonic oscillation simulating organic strand flexibility
              float decay = exp(-age * 4.6);
              float wave = sin(age * 13.5 - normDist * 3.6);

              vec2 dir = u_impulseDir[i];
              // Subtle perpendicular curl to simulate physical strand curvature
              vec2 curl = vec2(-dir.y, dir.x) * 0.24;

              totalDisp += (dir + curl) * falloff * wave * decay * 0.024;
            }
          }
        }

        // Sample the exact reference image with organic displaced UVs
        vec2 sampleUV = clamp(v_uv - totalDisp, vec2(0.001), vec2(0.999));
        vec4 color = texture2D(u_image, sampleUV);

        // Organic strand brightness flare when agitated by the cursor
        float dispMag = length(totalDisp);
        if (dispMag > 0.0004) {
          float blueStrandMask = smoothstep(0.12, 0.45, color.b);
          color.rgb += vec3(0.0, 0.35, 0.75) * dispMag * 10.0 * blueStrandMask;
        }

        gl_FragColor = color;
      }
    `;

    const vertShader = this.compileStrandShader(gl, gl.VERTEX_SHADER, vsSource);
    const fragShader = this.compileStrandShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vertShader || !fragShader) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);
    this.infinityProgram = program;

    // Full-screen quad buffer
    const quadVerts = new Float32Array([
      -1, -1,
      1, -1,
      -1, 1,
      -1, 1,
      1, -1,
      1, 1
    ]);
    this.infinityQuadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.infinityQuadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

    // Upload exact reference image texture
    this.infinityTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.infinityTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  }

  private compileStrandShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('Shader compile failed:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  onInfinityMouseMove(event: MouseEvent) {
    if (!this.infinityCanvasRef) return;
    const canvas = this.infinityCanvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const curNormX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const curNormY = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));

    if (!this.infinityMouseInside) {
      this.infinityMouseInside = true;
      this.infinityPrevMouseNormX = curNormX;
      this.infinityPrevMouseNormY = curNormY;
    }

    const deltaX = curNormX - this.infinityPrevMouseNormX;
    const deltaY = curNormY - this.infinityPrevMouseNormY;
    this.infinityPrevMouseNormX = curNormX;
    this.infinityPrevMouseNormY = curNormY;

    this.infinityMouseNormX = curNormX;
    this.infinityMouseNormY = curNormY;

    this.infinityMouseVx = this.infinityMouseVx * 0.5 + deltaX * 0.5;
    this.infinityMouseVy = this.infinityMouseVy * 0.5 + deltaY * 0.5;

    const speed = Math.hypot(this.infinityMouseVx, this.infinityMouseVy);

    // Check if mouse is directly over the blue infinity strands/symbol
    const maskC = Math.floor(curNormX * this.infinityMaskCols);
    const maskR = Math.floor(curNormY * this.infinityMaskRows);
    const maskIdx = maskR * this.infinityMaskCols + maskC;
    const isOverStrands = this.infinitySymbolMask[maskIdx] === 1;

    // Only create organic impulses if over the blue infinity symbol
    if (isOverStrands && (speed > 0.002 || !this.hasRecentImpulseAt(curNormX, curNormY))) {
      this.spawnStrandImpulse(curNormX, curNormY, this.infinityMouseVx, this.infinityMouseVy);
    }
  }

  private hasRecentImpulseAt(nx: number, ny: number): boolean {
    for (let i = 0; i < this.MAX_IMPULSES; i++) {
      const imp = this.infinityImpulses[i];
      if (imp.life > 0 && imp.age < 0.25) {
        const d = Math.hypot(imp.x - nx, imp.y - ny);
        if (d < 0.04) return true;
      }
    }
    return false;
  }

  private spawnStrandImpulse(nx: number, ny: number, vx: number, vy: number) {
    if (this.prefersReducedMotion) return;

    let dirX = vx;
    let dirY = vy;
    const len = Math.hypot(dirX, dirY);

    if (len > 0.0001) {
      const clampedLen = Math.min(len, 0.045);
      dirX = (dirX / len) * (clampedLen / 0.045);
      dirY = (dirY / len) * (clampedLen / 0.045);
    } else {
      // Subtle ambient nudge if hovering over strands
      dirX = (Math.random() - 0.5) * 0.005;
      dirY = (Math.random() - 0.5) * 0.005;
    }

    const imp = this.infinityImpulses[this.infinityNextImpulseIdx];
    imp.x = nx;
    imp.y = ny;
    imp.dirX = dirX;
    imp.dirY = dirY;
    imp.radius = 0.16; // localized radius
    imp.age = 0.0;
    imp.life = 0.75; // decays over 0.75s

    this.infinityNextImpulseIdx = (this.infinityNextImpulseIdx + 1) % this.MAX_IMPULSES;
  }

  onInfinityMouseEnter(event: MouseEvent) {
    if (!this.infinityCanvasRef) return;
    const canvas = this.infinityCanvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const curNormX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const curNormY = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));

    this.infinityMouseInside = true;
    this.infinityMouseNormX = curNormX;
    this.infinityMouseNormY = curNormY;
    this.infinityPrevMouseNormX = curNormX;
    this.infinityPrevMouseNormY = curNormY;
    this.infinityMouseVx = 0;
    this.infinityMouseVy = 0;
  }

  onInfinityMouseLeave() {
    this.infinityMouseInside = false;
    this.infinityMouseNormX = -1;
    this.infinityMouseNormY = -1;
    this.infinityMouseVx = 0;
    this.infinityMouseVy = 0;
  }

  private startNaturalStrandAnimationLoop() {
    if (this.infinityAnimId) {
      cancelAnimationFrame(this.infinityAnimId);
    }

    const loop = (now: number) => {
      const dt = Math.min((now - this.infinityLastFrameTime) / 1000, 0.04);
      this.infinityLastFrameTime = now;

      this.renderNaturalStrandFrame(dt);
      this.infinityAnimId = requestAnimationFrame(loop);
    };

    this.infinityAnimId = requestAnimationFrame(loop);
  }

  private renderNaturalStrandFrame(dt: number) {
    // 1. Age and update impulses
    const posArr = new Float32Array(this.MAX_IMPULSES * 2);
    const dirArr = new Float32Array(this.MAX_IMPULSES * 2);
    const radiusArr = new Float32Array(this.MAX_IMPULSES);
    const ageArr = new Float32Array(this.MAX_IMPULSES);
    const lifeArr = new Float32Array(this.MAX_IMPULSES);

    for (let i = 0; i < this.MAX_IMPULSES; i++) {
      const imp = this.infinityImpulses[i];
      if (imp.life > 0) {
        imp.age += dt;
        if (imp.age >= imp.life) {
          imp.life = 0;
        }
      }

      posArr[i * 2] = imp.x;
      posArr[i * 2 + 1] = imp.y;
      dirArr[i * 2] = imp.dirX;
      dirArr[i * 2 + 1] = imp.dirY;
      radiusArr[i] = imp.radius;
      ageArr[i] = imp.age;
      lifeArr[i] = imp.life;
    }

    // 2. Render WebGL natural strand deflection shader
    if (this.infinityGl && this.infinityProgram && this.infinityImage) {
      const gl = this.infinityGl;
      gl.useProgram(this.infinityProgram);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.infinityQuadBuffer);
      const aPos = gl.getAttribLocation(this.infinityProgram, 'a_position');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.infinityTexture);
      gl.uniform1i(gl.getUniformLocation(this.infinityProgram, 'u_image'), 0);

      gl.uniform1f(gl.getUniformLocation(this.infinityProgram, 'u_aspect'), 16.0 / 9.0);

      gl.uniform2fv(gl.getUniformLocation(this.infinityProgram, 'u_impulsePos'), posArr);
      gl.uniform2fv(gl.getUniformLocation(this.infinityProgram, 'u_impulseDir'), dirArr);
      gl.uniform1fv(gl.getUniformLocation(this.infinityProgram, 'u_impulseRadius'), radiusArr);
      gl.uniform1fv(gl.getUniformLocation(this.infinityProgram, 'u_impulseAge'), ageArr);
      gl.uniform1fv(gl.getUniformLocation(this.infinityProgram, 'u_impulseLife'), lifeArr);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else if (this.infinity2dCtx && this.infinityImage && this.infinityCanvasWidth > 0) {
      // 2D canvas fallback: direct original image rendering
      this.infinity2dCtx.drawImage(this.infinityImage, 0, 0, this.infinityCanvasWidth, this.infinityCanvasHeight);
    }

    this.infinityMouseVx *= 0.7;
    this.infinityMouseVy *= 0.7;
  }

  private destroyInfinityParticleSystem() {
    if (this.infinityAnimId) {
      cancelAnimationFrame(this.infinityAnimId);
      this.infinityAnimId = null;
    }
    if (this.infinityResizeObserver) {
      this.infinityResizeObserver.disconnect();
      this.infinityResizeObserver = null;
    }
    if (this.infinityReducedMotionQuery && this.infinityMediaListener) {
      this.infinityReducedMotionQuery.removeEventListener('change', this.infinityMediaListener);
    }
    if (this.infinityGl) {
      if (this.infinityTexture) this.infinityGl.deleteTexture(this.infinityTexture);
      if (this.infinityProgram) this.infinityGl.deleteProgram(this.infinityProgram);
      if (this.infinityQuadBuffer) this.infinityGl.deleteBuffer(this.infinityQuadBuffer);
      this.infinityGl = null;
    }
  }

  // ===== ACCOUNTS PAGE STATE & METHODS =====

  // Exposed service signals
  readonly accountRecords = this.accountsService.filteredAccounts;
  readonly accountGroups = this.accountsService.groups;
  readonly totalAccountsCount = this.accountsService.totalCount;
  readonly isAccountLoading = this.accountsService.isLoading;
  readonly accountHasFilters = this.accountsService.hasActiveFilters;
  readonly accountSearchQuery = this.accountsService.searchQuery;
  readonly accountUserTypeFilter = this.accountsService.userTypeFilter;
  readonly accountActiveFilter = this.accountsService.activeFilter;
  readonly accountStatusFilter = this.accountsService.statusFilter;

  // Tab: 'list' | 'owner'
  accountActiveTab = signal<'list' | 'owner'>('list');

  // Segment: 'user' | 'group'
  accountSegment = signal<'user' | 'group'>('user');

  // Scope dropdown
  accountScopeDropdownOpen = signal<boolean>(false);
  accountScopeValue = signal<string>('All users');

  // User-type filter dropdown
  accountUserTypeDropdownOpen = signal<boolean>(false);

  // Active status filter dropdown
  accountActiveStatusDropdownOpen = signal<boolean>(false);

  // Account status filter dropdown
  accountStatusDropdownOpen = signal<boolean>(false);

  // Pagination
  readonly accountPageSize = 10;
  accountCurrentPage = signal<number>(1);

  readonly accountTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.accountRecords().length / this.accountPageSize))
  );

  readonly accountPagedRecords = computed(() => {
    const page = this.accountCurrentPage();
    const start = (page - 1) * this.accountPageSize;
    return this.accountRecords().slice(start, start + this.accountPageSize);
  });

  setAccountTab(tab: 'list' | 'owner') {
    this.accountActiveTab.set(tab);
  }

  setAccountSegment(seg: 'user' | 'group') {
    this.accountSegment.set(seg);
    this.accountCurrentPage.set(1);
  }

  toggleAccountScopeDropdown(event?: Event) {
    if (event) event.stopPropagation();
    this.accountScopeDropdownOpen.update(v => !v);
    this.accountUserTypeDropdownOpen.set(false);
    this.accountActiveStatusDropdownOpen.set(false);
    this.accountStatusDropdownOpen.set(false);
  }

  selectAccountScope(value: string, event?: Event) {
    if (event) event.stopPropagation();
    this.accountScopeValue.set(value);
    this.accountScopeDropdownOpen.set(false);
  }

  toggleAccountUserTypeDropdown(event?: Event) {
    if (event) event.stopPropagation();
    this.accountUserTypeDropdownOpen.update(v => !v);
    this.accountScopeDropdownOpen.set(false);
    this.accountActiveStatusDropdownOpen.set(false);
    this.accountStatusDropdownOpen.set(false);
  }

  selectAccountUserType(value: AccountUserType | 'all', event?: Event) {
    if (event) event.stopPropagation();
    this.accountsService.setUserType(value);
    this.accountUserTypeDropdownOpen.set(false);
    this.accountCurrentPage.set(1);
  }

  toggleAccountActiveStatusDropdown(event?: Event) {
    if (event) event.stopPropagation();
    this.accountActiveStatusDropdownOpen.update(v => !v);
    this.accountScopeDropdownOpen.set(false);
    this.accountUserTypeDropdownOpen.set(false);
    this.accountStatusDropdownOpen.set(false);
  }

  selectAccountActiveStatus(value: AccountActiveStatus | 'all', event?: Event) {
    if (event) event.stopPropagation();
    this.accountsService.setActiveStatus(value);
    this.accountActiveStatusDropdownOpen.set(false);
    this.accountCurrentPage.set(1);
  }

  toggleAccountStatusDropdown(event?: Event) {
    if (event) event.stopPropagation();
    this.accountStatusDropdownOpen.update(v => !v);
    this.accountScopeDropdownOpen.set(false);
    this.accountUserTypeDropdownOpen.set(false);
    this.accountActiveStatusDropdownOpen.set(false);
  }

  selectAccountStatus(value: AccountStatus | 'all', event?: Event) {
    if (event) event.stopPropagation();
    this.accountsService.setAccountStatus(value);
    this.accountStatusDropdownOpen.set(false);
    this.accountCurrentPage.set(1);
  }

  onAccountSearchInput(q: string) {
    this.accountsService.setSearch(q);
    this.accountCurrentPage.set(1);
  }

  clearAccountFilters() {
    this.accountsService.clearFilters();
    this.accountCurrentPage.set(1);
    this.accountScopeDropdownOpen.set(false);
    this.accountUserTypeDropdownOpen.set(false);
    this.accountActiveStatusDropdownOpen.set(false);
    this.accountStatusDropdownOpen.set(false);
  }

  accountPrevPage() {
    this.accountCurrentPage.update(p => Math.max(1, p - 1));
  }

  accountNextPage() {
    this.accountCurrentPage.update(p => Math.min(this.accountTotalPages(), p + 1));
  }

  closeAllAccountDropdowns() {
    this.accountScopeDropdownOpen.set(false);
    this.accountUserTypeDropdownOpen.set(false);
    this.accountActiveStatusDropdownOpen.set(false);
    this.accountStatusDropdownOpen.set(false);
  }
}




