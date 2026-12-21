import { Component, OnInit } from '@angular/core';
import { SalesService } from '../../service/sales/sales.service';

type CommissionSource = 'USER_PRICE' | 'USER_SERVICE' | 'DEFAULT' | 'NONE' | 'NOT_APPLICABLE';

interface Bucket {
  lines: number;
  quantity: number;
  gross: number;
  discount: number;
  net: number;
  commission: number;
}

interface Totals {
  totalCuts: number;
  totalServices: number;
  totalProducts: number;
  totalGross: number;
  totalDiscount: number;
  totalNet: number;
  totalCommission: number;
  totalCommissionBase: number;
  services: Bucket;
  products: Bucket;
}

interface DayGroup {
  day: string;          // YYYY-MM-DD (UTC, igual que el pipe de fecha del template)
  cuts: any[];
  count: number;
  net: number;
  commission: number;
}

const emptyBucket = (): Bucket => ({ lines: 0, quantity: 0, gross: 0, discount: 0, net: 0, commission: 0 });

const emptyTotals = (): Totals => ({
  totalCuts: 0,
  totalServices: 0,
  totalProducts: 0,
  totalGross: 0,
  totalDiscount: 0,
  totalNet: 0,
  totalCommission: 0,
  totalCommissionBase: 0,
  services: emptyBucket(),
  products: emptyBucket()
});

@Component({
  selector: 'app-barber-dashboard',
  templateUrl: './barber-dashboard.component.html',
  styleUrl: './barber-dashboard.component.css'
})
export class BarberDashboardComponent implements OnInit {
  isDataLoaded = false;
  loading = false;

  filterMode: 'today' | 'range' = 'today';
  startDate = '';
  endDate = '';

  minDate = '';
  maxDate = '';

  activeTab: 'cuts' | 'services' = 'cuts';
  showHelp = false;

  cuts: any[] = [];
  byService: any[] = [];
  dayGroups: DayGroup[] = [];
  maxServiceCommission = 0;

  totals: Totals = emptyTotals();

  constructor(private salesService: SalesService) { }

  ngOnInit(): void {
    this.setupDateLimits();
    this.loadReport();
  }

  // ───────────── Derivados para la vista ─────────────

  /** De lo que pagaron los clientes por productos, el % que te queda a ti. */
  get effectiveRate(): number {
    return this.totals.totalCommissionBase > 0
      ? (this.totals.totalCommission / this.totals.totalCommissionBase) * 100
      : 0;
  }

  /** Comisión promedio por producto vendido. */
  get avgCommission(): number {
    return this.totals.totalProducts > 0
      ? this.totals.totalCommission / this.totals.totalProducts
      : 0;
  }

  get hasProducts(): boolean {
    return this.totals.totalProducts > 0;
  }

  get isMultiDay(): boolean {
    return this.dayGroups.length > 1;
  }

  // ───────────── Fechas ─────────────

  setupDateLimits(): void {
    const today = new Date();
    this.maxDate = this.formatDateToYYYYMMDD(today);

    const oneMonthAgo = new Date(today);
    oneMonthAgo.setMonth(today.getMonth() - 1);
    this.minDate = this.formatDateToYYYYMMDD(oneMonthAgo);
  }

  private formatDateToYYYYMMDD(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  onFilterModeChange(): void {
    if (this.filterMode === 'today') {
      this.startDate = '';
      this.endDate = '';
      this.loadReport();
    }
  }

  applyRangeFilter(): void {
    if (!this.startDate || !this.endDate) return;

    if (this.startDate < this.minDate || this.endDate > this.maxDate || this.startDate > this.endDate) {
      console.warn('El rango de fechas no es válido.');
      return;
    }

    this.loadReport();
  }

  // ───────────── Carga ─────────────

  async loadReport(): Promise<void> {
    this.loading = true;
    try {
      const data = this.filterMode === 'range'
        ? await this.salesService.getMyCutsReport(this.startDate, this.endDate)
        : await this.salesService.getMyCutsReport();

      this.cuts = data.cuts ?? [];

      // Primero lo que sí comisiona (mayor comisión arriba), luego los servicios por lo cobrado
      this.byService = (data.byService ?? [])
        .slice()
        .sort((a: any, b: any) => b.commission - a.commission || b.net - a.net);

      const base = emptyTotals();
      this.totals = {
        ...base,
        ...data.totals,
        services: { ...base.services, ...(data.totals?.services ?? {}) },
        products: { ...base.products, ...(data.totals?.products ?? {}) }
      };

      this.maxServiceCommission = this.byService.reduce(
        (max: number, s: any) => Math.max(max, s.commission), 0
      );
      this.dayGroups = this.groupByDay(this.cuts);

      this.isDataLoaded = true;
    } catch (error) {
      console.error('Error cargando mis cortes:', error);
    } finally {
      this.loading = false;
    }
  }

  private groupByDay(cuts: any[]): DayGroup[] {
    const map = new Map<string, DayGroup>();

    for (const c of cuts) {
      const day = new Date(c.saleDate).toISOString().slice(0, 10);
      if (!map.has(day)) {
        map.set(day, { day, cuts: [], count: 0, net: 0, commission: 0 });
      }
      const g = map.get(day)!;
      g.cuts.push(c);
      g.count += 1;
      g.net += c.netPrice;
      g.commission += c.commissionAmount;
    }

    // Más reciente primero
    return [...map.values()].sort((a, b) => b.day.localeCompare(a.day));
  }

  // ───────────── Helpers de presentación ─────────────

  serviceBarWidth(commission: number): number {
    return this.maxServiceCommission > 0
      ? Math.max((commission / this.maxServiceCommission) * 100, 3)
      : 0;
  }

  itemTypeLabel(type: string): string {
    switch (type) {
      case 'SERVICE': return 'Servicio';
      case 'PRODUCT': return 'Producto';
      default: return 'Otro';
    }
  }

  sourceLabel(source: CommissionSource): string {
    switch (source) {
      case 'USER_PRICE': return 'Tu porcentaje para este precio';
      case 'USER_SERVICE': return 'Tu porcentaje en este producto';
      case 'DEFAULT': return 'Porcentaje general del producto';
      case 'NOT_APPLICABLE': return 'La comisión de los servicios se calcula y se entrega aparte';
      default: return 'Sin porcentaje asignado';
    }
  }

  sourceIcon(source: CommissionSource): string {
    switch (source) {
      case 'USER_PRICE': return 'bi-bullseye';
      case 'USER_SERVICE': return 'bi-person-check';
      case 'DEFAULT': return 'bi-sliders';
      case 'NOT_APPLICABLE': return 'bi-dash-circle';
      default: return 'bi-slash-circle';
    }
  }

  getPaymentIcon(method: string): string {
    const m = method?.toUpperCase();
    if (m === 'EFECTIVO') return 'bi-cash';
    if (m === 'TRANSFERENCIA') return 'bi-phone';
    return 'bi-credit-card';
  }

  trackByDay = (_: number, g: DayGroup) => g.day;
  trackBySale = (_: number, c: any) => `${c.saleId}-${c.service}-${c.unitPrice}`;
}