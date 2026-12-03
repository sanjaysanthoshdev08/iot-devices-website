import { Injectable, computed, signal, inject, effect, untracked } from '@angular/core';
import { DeviceAccessService, DeviceResponse, DevicePageResponse, DeviceStatusSummary, DeviceConnectionStatus } from './device-access.service';
import { Observable } from 'rxjs';
import { ApiResponse } from './auth.service';

export type SystemStatus = 'online' | 'warning' | 'offline' | 'nodata';

@Injectable({
  providedIn: 'root'
})
export class SystemRecordsService {
  private readonly deviceAccessService = inject(DeviceAccessService);

  // Core system records state - strictly initialized as empty (no eager loading, no localStorage)
  readonly devices = signal<DeviceResponse[]>([]);
  readonly currentPage = signal<number>(0);
  readonly pageSize = signal<number>(10);
  readonly totalElements = signal<number>(0);
  readonly totalPages = signal<number>(0);
  readonly isFirst = signal<boolean>(true);
  readonly isLast = signal<boolean>(true);

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string>('');

  // Overview real-count loading state (Issue 4)
  readonly isOverviewLoaded = signal<boolean>(false);
  readonly isOverviewLoading = signal<boolean>(false);
  readonly isOverviewError = signal<string>('');

  // Filtering & Local Search state ("Search this page")
  readonly statusFilter = signal<'all' | SystemStatus>('all');
  readonly searchQuery = signal<string>('');

  // Summary Metrics
  // "All" reflects backend totalElements count when loaded, and "—" while loading.
  // Real-time telemetry (Online/Warning/Offline) is unavailable until live telemetry streaming exists;
  // displayed as "—", not fabricated zero or fake active counts.
  readonly totalCount = computed(() => {
    if (this.isOverviewLoading()) {
      return '—';
    }
    return this.totalElements();
  });
  // Live status counts come from the backend status summary once it has loaded; until then (or if it
  // fails) they stay "—", never a made-up zero.
  readonly fleetStatus = signal<DeviceStatusSummary | null>(null);

  // Live status of the devices on the current page, by device id (empty until it loads).
  readonly liveStatus = signal<Record<number, DeviceConnectionStatus>>({});
  private liveRequestId = 0;
  readonly onlineCount = computed(() => { const f = this.fleetStatus(); return f ? f.online : '—'; });
  readonly warningCount = computed(() => { const f = this.fleetStatus(); return f ? f.warning : '—'; });
  readonly offlineCount = computed(() => { const f = this.fleetStatus(); return f ? f.offline : '—'; });

  // Filtered dataset for the table view on the current page
  readonly filteredSystems = computed(() => {
    let list = this.devices();
    const query = this.searchQuery().trim().toLowerCase();

    if (query) {
      list = list.filter(item => 
        (item.systemName && item.systemName.toLowerCase().includes(query)) ||
        (item.deviceCode && item.deviceCode.toLowerCase().includes(query)) ||
        (item.serialNumber && item.serialNumber.toLowerCase().includes(query)) ||
        (item.model && item.model.toLowerCase().includes(query)) ||
        (item.customerEmails && item.customerEmails.some(e => e.toLowerCase().includes(query))) ||
        (item.distributorName && item.distributorName.toLowerCase().includes(query)) ||
        (item.branchName && item.branchName.toLowerCase().includes(query)) ||
        (item.ownerUserId !== null && String(item.ownerUserId).includes(query))
      );
    }

    const wanted = this.statusFilter();
    if (wanted !== 'all') {
      const live = this.liveStatus();
      list = list.filter(item => {
        const st = live[item.id]?.status;
        if (!st) return false;
        switch (wanted) {
          case 'online': return st === 'ONLINE' || st === 'WARNING';
          case 'warning': return st === 'WARNING';
          case 'offline': return st === 'OFFLINE';
          case 'nodata': return st === 'NO_DATA';
        }
      });
    }

    return list;
  });

  constructor() {
    // Whenever the page of systems changes, fetch the live status of exactly those devices.
    effect(() => {
      const ids = this.devices().map(d => d.id);
      untracked(() => this.fetchLiveStatus(ids));
    });
    // Eager constructor loading removed as per Step 9 Part 3:
    // Protected records load only after backend-authorized dashboard entry.
  }

  /**
   * Request device page from DeviceAccessService (GET /api/v1/devices?page={page}&size={size})
   */
  loadSystems(page: number = 0, size: number = 10): Observable<ApiResponse<DevicePageResponse>> {
    this.isLoading.set(true);
    this.errorMessage.set('');
    return this.deviceAccessService.listDevices(page, size);
  }

  /**
   * Apply verified backend page response to in-memory state
   */
  setPageData(pageData: DevicePageResponse) {
    this.devices.set(pageData.content || []);
    this.currentPage.set(pageData.number);
    this.pageSize.set(pageData.size);
    this.totalElements.set(pageData.totalElements);
    this.totalPages.set(pageData.totalPages);
    this.isFirst.set(pageData.first);
    this.isLast.set(pageData.last);
    this.isLoading.set(false);
    this.errorMessage.set('');
    this.isOverviewLoaded.set(true);
    this.isOverviewLoading.set(false);
    this.isOverviewError.set('');
  }

  setOverviewCount(total: number) {
    this.totalElements.set(total);
    this.isOverviewLoaded.set(true);
    this.isOverviewLoading.set(false);
    this.isOverviewError.set('');
  }

  setOverviewError(err: string) {
    this.isOverviewLoading.set(false);
    this.isOverviewError.set(err);
  }

  /**
   * Set error state on failure (never falls back to localStorage or mock records)
   */
  setError(message: string) {
    this.devices.set([]);
    this.errorMessage.set(message);
    this.isLoading.set(false);
  }

  /**
   * Clear all records and pagination state on logout/new login/auth clear
   */
  clear() {
    this.fleetStatus.set(null);
    this.liveStatus.set({});
    this.devices.set([]);
    this.currentPage.set(0);
    this.totalElements.set(0);
    this.totalPages.set(0);
    this.isFirst.set(true);
    this.isLast.set(true);
    this.isLoading.set(false);
    this.errorMessage.set('');
    this.isOverviewLoaded.set(false);
    this.isOverviewLoading.set(false);
    this.isOverviewError.set('');
    this.searchQuery.set('');
    this.statusFilter.set('all');
  }

  /** Re-fetch the live status of the systems currently on the page (also called every 15 seconds). */
  refreshLiveStatus() {
    this.fetchLiveStatus(this.devices().map(d => d.id));
  }

  private fetchLiveStatus(ids: number[]) {
    const request = ++this.liveRequestId;
    if (ids.length === 0) {
      this.liveStatus.set({});
      return;
    }
    this.deviceAccessService.getConnectionStatus(ids.slice(0, 100)).subscribe({
      next: (res) => {
        if (request !== this.liveRequestId) return;       // an older answer must not overwrite a newer one
        const map: Record<number, DeviceConnectionStatus> = {};
        for (const item of res?.data ?? []) map[item.deviceId] = item;
        this.liveStatus.set(map);
      },
      error: () => { /* keep what is shown; the next refresh tries again */ }
    });
  }

  setStatusFilter(status: 'all' | SystemStatus) {
    this.statusFilter.set(status);
  }

  setSearchQuery(query: string) {
    this.searchQuery.set(query);
  }

  clearFilters() {
    this.statusFilter.set('all');
    this.searchQuery.set('');
  }
}
