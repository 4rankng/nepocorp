/**
 * useTripFormDispatch — derived values, effects, and submit logic for the trip form.
 *
 * Extracted from useTripForm.ts during M3 decomposition (T3.1.3).
 * Receives state from useTripFormState, computes derived values (fuel cost,
 * toll cost, profit, completion), orchestrates effects (route auto-fill,
 * pricing, driver salary), and exposes the submit handler.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { canViewRevenue, FuelMode, LoadingType, FUEL_PRICE_PER_LITER_FALLBACK, FUEL_LOADED_NORM_FALLBACK, FUEL_EMPTY_NORM_FALLBACK, computeTripDriverSalary, computeTripTotals } from '@tingting/shared';
import type { ComputeTripTotalsOutput, PricingTable, TripDetail, TripLeg, PaginatedResponse } from '@tingting/shared';
import { resolveFuelRates } from '../lib/fuel-target';
import { useFuelConfig } from './useQueries';
import { useAuth } from './useAuth';
import { tripClient } from '../api/tripClient';
import { configClient } from '../api/configClient';
import { qk } from '../api/keys';

import type { TripOptions, RouteOption } from './useTripOptions';
import { useTripFormLegs } from './useTripFormLegs';
import type { FormLeg } from './useTripFormLegs';
import { useTripFormPhotos } from './useTripFormPhotos';
import type { UploadingState, ContainerPhotoUploadResult } from './useTripFormPhotos';
import { createDefaultFuelAllocations, type UseTripFormStateReturn, type CompletionStatus } from './useTripFormState';
import { activeFuelSuppliers, normalizeFuelAllocationRows } from '../components/trip/fuelAllocationRows';
import { useCatalogs } from './useCatalogs';
import {
  requiredTripFieldProgress,
  createFallbackLegsFromRouteName,
  resolveContainerCount,
} from './tripFormDispatchUtils';
import { usePersistedContainerType } from './usePersistedContainerType';
import { moneyInputToNumber } from '../lib/moneyInput';
import { useTripFormSubmit } from './use-trip-form-submit';

const FUEL_PRICE_PER_LITER = FUEL_PRICE_PER_LITER_FALLBACK;
const LOADED_RATE = FUEL_LOADED_NORM_FALLBACK;
const EMPTY_RATE = FUEL_EMPTY_NORM_FALLBACK;

function moneyOrZero(value: string): number {
  return moneyInputToNumber(value) ?? 0;
}

export interface UseTripFormDispatchParams {
  state: UseTripFormStateReturn;
  options: TripOptions;
  isEditMode: boolean;
  existingTrip: TripDetail | undefined;
}

export interface UseTripFormDispatchReturn {
  legs: FormLeg[];
  addLeg: () => void;
  removeLeg: (idx: number) => void;
  updateLeg: (idx: number, field: keyof FormLeg, value: string) => void;
  photoUrls: string[];
  uploadPhotos: (files: FileList, tripId?: number) => Promise<void>;
  removePhoto: (idx: number) => void;
  uploadContainerPhoto: (file: File, tripId: number | undefined, rowKey: string, type: 'CONTAINER' | 'SEAL', containerId?: number) => Promise<ContainerPhotoUploadResult>;
  revokeRowPhotos: (rowKey: string) => void;
  revokeContainerPhoto: (rowKey: string, type: 'CONTAINER' | 'SEAL', objectUrl: string) => void;
  suggestedPrice: number | null;
  estimatedFuelCost: number;
  estimatedTollCost: number;
  estimatedProfit: number;
  completionStatus: CompletionStatus;
  requiredFieldsFilled: number;
  totalRequiredFields: number;
  uploading: UploadingState;
  handleSubmit: (e?: React.FormEvent) => Promise<number | undefined>;
  createdTripId: number | null;
  selectedRouteData: RouteOption | null;
  driverBaseSalary: number;
  roadAllowanceBaseApplied?: number;
  tollPerStationApplied?: number;
  returnCargoBonusApplied?: number;
  twoPointDeliveryDefault?: number;
  vehicleShiftDefault?: number;
  /** Live preview of the same computeTripTotals call the backend runs on save. */
  totals: ComputeTripTotalsOutput;
  /** Committed legacy trip: fuel is pinned to the stored row, not recomputed. */
  fuelFrozenLegacy: boolean;
}

export function useTripFormDispatch(params: UseTripFormDispatchParams): UseTripFormDispatchReturn {
  const { state: s, options, isEditMode, existingTrip } = params;
  const { user } = useAuth();
  const showRevenue = user ? canViewRevenue(user.role) : true;
  const lastPopulatedTripId = useRef<number | undefined>(undefined);
  // Fuel-allocation reseeds need the live supplier catalog so the reseeded
  // rows already carry the standard catalog points.
  const { data: catalogData } = useCatalogs();

  usePersistedContainerType({
    tripId: existingTrip?.id,
    enabled: isEditMode,
    plannedContainerTypeId: s.plannedContainerTypeId,
    setPlannedContainerTypeId: s.setPlannedContainerTypeId,
    refreshNonce: s.resetToggle,
  });

  const { data: roadConfig } = useQuery({
    queryKey: qk.catalogs.roadConfig,
    queryFn: () => configClient.getRoadConfig(),
    staleTime: 10 * 60 * 1000,
  });

  // Live fuel config; null while the query is cold. Feeds resolveFuelRates
  // for the totals preview below.
  const { data: fuelConfig } = useFuelConfig();

  useEffect(() => {
    // Only derive revenue from splits when at least one split is populated.
    // When both are blank, leave the seeded stored value intact so an untouched
    // form neither displays nor serializes a misleading 0. The persisted value
    // is resolved server-side from whatever splits are actually sent
    // (undefined = not-provided; feedback202606 A3 §9).
    if (!s.revenueEmptyReturn.trim() && !s.revenueCombine.trim()) return;
    const emptyReturn = moneyOrZero(s.revenueEmptyReturn);
    const combine = moneyOrZero(s.revenueCombine);
    s.setRevenue(String(emptyReturn + combine));
    // 's' object omitted: individual s.* fields listed are the correct granularity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.revenueEmptyReturn, s.revenueCombine]);

  const { legs, setLegs, addLeg, removeLeg, updateLeg } = useTripFormLegs(options.routes, s.routeId, isEditMode);
  const { photoUrls, uploading, uploadPhotos, removePhoto,
    uploadContainerPhoto, flushPendingContainerPhotos, revokeRowPhotos, revokeContainerPhoto } = useTripFormPhotos(s.setError);

  useEffect(() => {
    if (!isEditMode || !existingTrip) return;
    // resetForm() (called on the 409 silent-retry path) bumps s.resetToggle.
    // Clear the populate-guard so the form re-syncs from the freshly-refetched
    // trip data — without this the same trip id would short-circuit the
    // re-population and leave the fields blank after a 409 reset.
    if (s.resetToggle) lastPopulatedTripId.current = undefined;
    if (existingTrip.id === lastPopulatedTripId.current) return;

    // Main info fields — useState initializers run once before the query
    // resolves, so any field read at mount time ends up empty when
    // existingTrip arrives after first render. Mirror every main-info setter
    // here so the form repopulates correctly on mount, on 409 refetch, and on
    // navigating between two edit trips. Same pattern as the instructions
    // sync below.
    s.setDepartureDate(existingTrip.departureDate || '');
    s.setCustomerId(existingTrip.customerId != null ? String(existingTrip.customerId) : '');
    s.setTruckId(existingTrip.truckId != null ? String(existingTrip.truckId) : '');
    s.setTrailerType(existingTrip.trailerType ?? '');
    s.setDriverId(existingTrip.driverId != null ? String(existingTrip.driverId) : '');
    s.setCargoTypeId(existingTrip.cargoTypeId != null ? String(existingTrip.cargoTypeId) : '');
    s.setCustomerReference(existingTrip.customerReference ?? '');
    s.setShipmentId(existingTrip.shipmentId != null ? String(existingTrip.shipmentId) : '');
    s.setContainerCount(existingTrip.containerCount != null ? String(existingTrip.containerCount) : '1');
    s.setCompletedAt(existingTrip.completedAt ? existingTrip.completedAt.slice(0, 10) : '');

    s.setRouteId(String(existingTrip.routeId));
    s.setFuelMode(existingTrip.fuelMode);
    s.setFuelLitersOverride(existingTrip.fuelLitersOverride ? String(existingTrip.fuelLitersOverride) : '');
    s.setFuelSupplementLiters(existingTrip.fuelSupplementLiters ? String(existingTrip.fuelSupplementLiters) : '');
    s.setFuelSupplementReason(existingTrip.fuelSupplementReason || '');
    s.setTollsDiscount(existingTrip.tollsDiscount ? String(existingTrip.tollsDiscount) : '');
    s.setTollsAddition(existingTrip.tollsAddition ? String(existingTrip.tollsAddition) : '');
    s.setTollsStations(existingTrip.tollsStations != null ? String(existingTrip.tollsStations) : '');
    s.setHasReturnCargo(!!existingTrip.hasReturnCargo);
    s.setDriverSalary(existingTrip.driverSalary ? String(existingTrip.driverSalary) : '');
    s.setTwoPointDeliveryBonus(existingTrip.twoPointDeliveryBonus && Number(existingTrip.twoPointDeliveryBonus) > 0 ? String(existingTrip.twoPointDeliveryBonus) : '');
    s.setVehicleShiftAllowance(existingTrip.vehicleShiftAllowance && Number(existingTrip.vehicleShiftAllowance) > 0 ? String(existingTrip.vehicleShiftAllowance) : '');
    if (existingTrip.revenueEmptyReturn) {
      s.setRevenueEmptyReturn(String(existingTrip.revenueEmptyReturn));
    } else if (existingTrip.revenue && (!existingTrip.revenueCombine || Number(existingTrip.revenueCombine) === 0)) {
      s.setRevenueEmptyReturn(String(existingTrip.revenue));
    } else {
      s.setRevenueEmptyReturn('');
    }
    s.setRevenueCombine(existingTrip.revenueCombine ? String(existingTrip.revenueCombine) : '');
    s.setCustomerCommission(existingTrip.customerCommission ? String(existingTrip.customerCommission) : '0');
    s.setTripWageDays(existingTrip.tripWageDays ? String(existingTrip.tripWageDays) : '');
    s.setNotes(existingTrip.notes || '');
    // Instructions (N2 / B1.3) arrive on the same detail payload as the rest of
    // the trip. Set them here — NOT just in useState — so the fields repopulate
    // when existingTrip resolves after mount (useState initializers run once,
    // before the query returns) and when navigating between two edit trips or
    // retrying after a 409 refetch. Without this the inputs stay blank and the
    // next save would overwrite the stored row with nulls.
    const inst = existingTrip.instructions;
    s.setContactName(inst?.contactName ?? '');
    s.setContactPhone(inst?.contactPhone ?? '');
    s.setInstructionsNotes(inst?.notes ?? '');
    s.setFuelActualUnitPrice(existingTrip.fuelActualUnitPrice != null ? String(existingTrip.fuelActualUnitPrice) : '');
    s.setFuelSupplierId(existingTrip.fuelSupplierId ?? null);
    // Normalize at the write site: the reseeded rows must already carry the
    // catalog standard rows, otherwise a repair-after-reseed races with this
    // effect inside React's batch and the catalog points can be lost.
    // catalogData is intentionally read without being a dep: when the catalog
    // is still cold, saved CREDIT rows land in `remaining` and the editor's
    // normalize effect (keyed on its own fuelSuppliers dep) completes the
    // merge once the catalog arrives. If this effect ever outlives the editor
    // on an OWN trip, that coupling must be revisited.
    s.setFuelAllocations(
      normalizeFuelAllocationRows(
        existingTrip.fuelAllocations?.length
          ? existingTrip.fuelAllocations.map(allocation => ({
              _key: String(allocation.id),
              point: allocation.paymentMethod === 'CASH' ? 'OUTSIDE' as const : 'CUSTOM' as const,
              enabled: true,
              supplierId: allocation.supplierId,
              paymentMethod: allocation.paymentMethod,
              liters: String(allocation.liters),
              unitPrice: allocation.unitPrice != null ? String(Number(allocation.unitPrice)) : '',
            }))
          : existingTrip.fuelSupplierId && Number(existingTrip.fuelLiters) > 0
            ? [{
                _key: `legacy-${existingTrip.id}`,
                point: 'CUSTOM' as const,
                enabled: true,
                supplierId: existingTrip.fuelSupplierId,
                paymentMethod: 'CREDIT' as const,
                liters: String(existingTrip.fuelLiters),
              }]
            : createDefaultFuelAllocations(),
        activeFuelSuppliers(catalogData?.suppliers),
      ),
    );
    s.setPhotoUrls(existingTrip.photoUrls || []);

    s.setCarrierType(existingTrip.carrierType ?? 'OWN');
    s.setVatRate(existingTrip.vatRate != null ? Number(existingTrip.vatRate) : 0.08);
    s.setExternalCarrierId(existingTrip.externalCarrierId ?? null);
    s.setExternalFreightCost(existingTrip.externalFreightCost ? String(existingTrip.externalFreightCost) : '');
    s.setExternalPlateNumber(existingTrip.externalPlateNumber ?? '');
    s.setExternalDriverName(existingTrip.externalDriverName ?? '');
    s.setExternalDriverPhone(existingTrip.externalDriverPhone ?? '');

    if (existingTrip.legs && existingTrip.legs.length > 0) {
      setLegs(existingTrip.legs.map((leg: TripLeg) => ({
        id: String(leg.id || Math.random()),
        sequence: leg.sequence,
        origin: leg.origin,
        destination: leg.destination,
        km: String(leg.km),
        loadingType: leg.loadingType as LoadingType,
      })));
    } else {
      setLegs(createFallbackLegsFromRouteName(existingTrip.route?.name));
    }

    lastPopulatedTripId.current = existingTrip.id;
    // 's' and 'setLegs' omitted: this effect populates form fields once when
    // existingTrip changes (guarded by lastPopulatedTripId ref); setters are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode, existingTrip, s.resetToggle]);

  useEffect(() => {
    if (s.truckId && options?.trucks && options?.trailers) {
      const selectedTruck = options.trucks.find(t => t.id === Number(s.truckId));
      if (selectedTruck?.currentTrailerId) {
        const trailer = options.trailers.find(t => t.id === selectedTruck.currentTrailerId);
        if (trailer) {
          s.setTrailerType(trailer.type === '20FT' ? '20FT' : '40FT');
        }
      }
    }
    // 's' omitted: individual s.* fields listed are the correct granularity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.truckId, options?.trucks, options?.trailers]);

  const pricingQuery = useQuery({
    queryKey: qk.trips.suggestedPrice(Number(s.customerId) || 0, Number(s.routeId) || 0, s.departureDate),
    queryFn: async () => {
      if (isEditMode && existingTrip?.customerId && existingTrip?.routeId) {
        const ptRes = await api.get<PaginatedResponse<PricingTable>>('/pricing-tables');
        const match = (ptRes.items || []).find(
          (pt: PricingTable) => pt.customerId === existingTrip.customerId && pt.routeId === existingTrip.routeId
        );
        if (match) return { price: Number(match.price) };
      }
      const res = await tripClient.getPricing(
        Number(s.customerId),
        Number(s.routeId),
        s.departureDate || undefined,
      );
      return res;
    },
    enabled: showRevenue && !!s.customerId && !!s.routeId,
    staleTime: 5 * 60 * 1000,
  });

  const suggestedPrice = showRevenue ? (pricingQuery.data?.price ?? null) : null;

  useEffect(() => {
    if (showRevenue && pricingQuery.data !== undefined && !isEditMode) {
      const count = resolveContainerCount(s.containerCount);
      {
        const prev = s.revenueEmptyReturn;
        if (!prev || prev === "0") s.setRevenueEmptyReturn(String(pricingQuery.data!.price * count));
        else if (Number(prev) === pricingQuery.data!.price) s.setRevenueEmptyReturn(String(pricingQuery.data!.price * count));
      }
      s.setRevenueCombine("0");
    }
    // 's' omitted: individual s.* fields listed are the correct granularity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRevenue, pricingQuery.data, s.containerCount, isEditMode]);

  const selectedRouteData = useMemo((): RouteOption | null => {
    if (s.routeId) {
      const found = options.routes.find(r => r.id === Number(s.routeId));
      if (found) return found;
    }
    if (isEditMode && existingTrip?.route) {
      return {
        id: existingTrip.route.id,
        label: existingTrip.route.name,
        name: existingTrip.route.name,
        distanceKm: existingTrip.route.distanceKm ?? undefined,
        isMountain: existingTrip.route.isMountain,
        fixedFuelAllowance: existingTrip.route.fixedFuelAllowance,
        tollsStations: existingTrip.route.tollsStations ?? undefined,
        driverSalary: existingTrip.route.driverSalary ?? undefined,
      };
    }
    return null;
  }, [s.routeId, options.routes, isEditMode, existingTrip]);

  useEffect(() => {
    if (!selectedRouteData) return;
    if (isEditMode && existingTrip && existingTrip.routeId === selectedRouteData.id) {
      return;
    }
    if (selectedRouteData.tollsStations != null) {
      s.setTollsStations(String(selectedRouteData.tollsStations));
    }
    if (selectedRouteData.fixedFuelAllowance != null) {
      s.setFuelLitersOverride(String(selectedRouteData.fixedFuelAllowance));
    }
    const hasConfiguredDriverSalary = (options.drivers.find(
      (driver) => driver.id === Number(s.driverId),
    )?.baseSalary ?? 0) > 0;
    if (!hasConfiguredDriverSalary) {
      if (selectedRouteData.driverSalary != null) {
        s.setDriverSalary(String(selectedRouteData.driverSalary));
      } else if (roadConfig?.defaultDriverSalary && Number(roadConfig.defaultDriverSalary) > 0) {
        s.setDriverSalary(String(roadConfig.defaultDriverSalary));
      }
    }
    if (roadConfig?.twoPointDeliveryBonus && Number(roadConfig.twoPointDeliveryBonus) > 0) {
      s.setTwoPointDeliveryBonus(String(roadConfig.twoPointDeliveryBonus));
    }
    if (roadConfig?.vehicleShiftDefault && Number(roadConfig.vehicleShiftDefault) > 0) {
      s.setVehicleShiftAllowance(String(roadConfig.vehicleShiftDefault));
    }
    // 's' and roadConfig fields omitted: this effect applies road-config defaults
    // only when the route changes; adding roadConfig deps would re-fire and
    // overwrite user edits on every config refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRouteData, isEditMode, existingTrip]);

  const driverBaseSalary = useMemo(
    () => options.drivers.find((driver) => driver.id === Number(s.driverId))?.baseSalary ?? 0,
    [options.drivers, s.driverId],
  );

  useEffect(() => {
    if (isEditMode) return;
    if (!s.driverId || !s.departureDate) return;
    if (driverBaseSalary <= 0) return;

    const startDate = new Date(s.departureDate);
    const days = s.completedAt
      ? Math.max(1, Math.ceil((new Date(s.completedAt).getTime() - startDate.getTime()) / (86400000)) + 1)
      : 1;

    s.setTripWageDays(s.tripWageDays || String(days));

    s.setDriverSalary(String(computeTripDriverSalary(driverBaseSalary, days)));
    // 's' omitted: individual s.* fields listed are the correct granularity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.driverId, s.departureDate, s.completedAt, driverBaseSalary, isEditMode]);

  const estimatedFuelCost = useMemo(() => {
    if (s.fuelMode === FuelMode.FLAT_RATE) {
      const liters = Number(s.fuelLitersOverride) || 0;
      return liters * FUEL_PRICE_PER_LITER;
    }
    const fixedRouteAllowance = Number(selectedRouteData?.fixedFuelAllowance || 0);
    if (fixedRouteAllowance > 0) {
      return fixedRouteAllowance * FUEL_PRICE_PER_LITER;
    }
    return legs.reduce((acc, leg) => {
      const km = Number(leg.km) || 0;
      const rate = leg.loadingType === LoadingType.HANG ? LOADED_RATE : EMPTY_RATE;
      return acc + (km / 100) * rate * FUEL_PRICE_PER_LITER;
    }, 0);
  }, [s.fuelMode, s.fuelLitersOverride, selectedRouteData, legs]);

  const estimatedTollCost = useMemo(() => {
    const base = isEditMode && existingTrip?.roadAllowanceBaseApplied ? Number(existingTrip.roadAllowanceBaseApplied) : 0;
    const discount = moneyOrZero(s.tollsDiscount);
    const addition = moneyOrZero(s.tollsAddition);
    const stations = Number(s.tollsStations) || 0;

    const perStation = isEditMode && existingTrip?.tollPerStationApplied
      ? Number(existingTrip.tollPerStationApplied)
      : (roadConfig ? Number(roadConfig.tollPerStation) : 55000);

    const returnBonus = s.hasReturnCargo
      ? (isEditMode && existingTrip?.returnCargoBonusApplied
          ? Number(existingTrip.returnCargoBonusApplied)
          : (roadConfig ? Number(roadConfig.returnCargoBonus) : 300000))
      : 0;

    const tongTienDiDuong = addition > 0
      ? addition
      : (base - (stations * perStation) + returnBonus);

    return Math.max(0, tongTienDiDuong - discount);
  }, [isEditMode, existingTrip, roadConfig, s.tollsDiscount, s.tollsAddition, s.tollsStations, s.hasReturnCargo]);

  const estimatedProfit = useMemo(
    () =>
      (Number(s.revenue) || 0) -
      estimatedFuelCost -
      estimatedTollCost -
      moneyOrZero(s.driverSalary) -
      moneyOrZero(s.twoPointDeliveryBonus) -
      moneyOrZero(s.vehicleShiftAllowance),
    [s.revenue, estimatedFuelCost, estimatedTollCost, s.driverSalary, s.twoPointDeliveryBonus, s.vehicleShiftAllowance],
  );

  // Single source for the finance panel's totals (TotalsPanel consumes
  // `totals` directly). Fuel rates resolve exactly like the backend's
  // updateTripFigures: snapshots from the stored row, live-config fallback
  // for uncommitted trips with zero snapshots, stored-row freeze for
  // committed legacy trips — so the previewed "tổng dầu chuyến" the fuel
  // allocation must reconcile with matches what saving will produce.
  const fuelRates = useMemo(() => resolveFuelRates({
    tripStatus: existingTrip?.status ?? null,
    snapshots: isEditMode && existingTrip ? existingTrip : null,
    liveConfig: fuelConfig ? {
      unitPrice: Number(fuelConfig.unitPrice) || 0,
      loadedNorm: Number(fuelConfig.loadedNorm) || 0,
      emptyNorm: Number(fuelConfig.emptyNorm) || 0,
      supplement: Number(fuelConfig.supplement) || 0,
    } : null,
    routeFixedAllowance: selectedRouteData?.fixedFuelAllowance != null
      ? Number(selectedRouteData.fixedFuelAllowance)
      : null,
    routeChanged: !!existingTrip && s.routeId !== '' && Number(s.routeId) !== existingTrip.routeId,
  }), [existingTrip, isEditMode, fuelConfig, selectedRouteData, s.routeId]);

  // Same expressions the return object exposes (edit snapshots win over live
  // road config) — hoisted so the totals memo reads the identical values.
  const roadAllowanceBaseApplied = isEditMode && existingTrip?.roadAllowanceBaseApplied
    ? Number(existingTrip.roadAllowanceBaseApplied)
    : undefined;
  const tollPerStationApplied = isEditMode && existingTrip?.tollPerStationApplied
    ? Number(existingTrip.tollPerStationApplied)
    : roadConfig ? Number(roadConfig.tollPerStation) : undefined;
  const returnCargoBonusApplied = isEditMode && existingTrip?.returnCargoBonusApplied
    ? Number(existingTrip.returnCargoBonusApplied)
    : roadConfig ? Number(roadConfig.returnCargoBonus) : undefined;

  const isMountainRoute = selectedRouteData?.isMountain ?? false;

  const totals = useMemo<ComputeTripTotalsOutput>(() => {
    const formattedLegs = legs.map((leg) => ({
      sequence: leg.sequence,
      km: Number(leg.km) || 0,
      loadingType: leg.loadingType,
    }));

    const computed = computeTripTotals({
      legs: formattedLegs,
      fuelMode: s.fuelMode,
      fuelLitersOverride: s.fuelLitersOverride ? Number(s.fuelLitersOverride) : null,
      fuelSupplementLiters: s.fuelSupplementLiters ? Number(s.fuelSupplementLiters) : 0,
      fuelLoadedNorm: fuelRates.fuelLoadedNorm,
      fuelEmptyNorm: fuelRates.fuelEmptyNorm,
      fuelPerTripSupplement: fuelRates.fuelPerTripSupplement,
      fuelUnitPrice: fuelRates.fuelUnitPrice,
      fuelActualUnitPrice: s.fuelActualUnitPrice !== '' ? Number(s.fuelActualUnitPrice) : null,
      isMountainRoute,
      mountainFixedAllowance: fuelRates.fixedAllowance,
      roadAllowanceBase: roadAllowanceBaseApplied ?? 0,
      tollsDiscount: s.tollsDiscount ? Number(s.tollsDiscount) : 0,
      tollsAddition: s.tollsAddition ? Number(s.tollsAddition) : 0,
      tollsStations: s.tollsStations ? Number(s.tollsStations) : 0,
      tollPerStation: tollPerStationApplied ?? 0,
      hasReturnCargo: s.hasReturnCargo,
      returnCargoBonus: returnCargoBonusApplied ?? 0,
      revenue: s.revenue ? Number(s.revenue) : 0,
      vatRate: Number(s.vatRate) || 0,
      // Per-purchase pricing: mirror the server's Σ-row-amounts totals so the
      // live preview matches what saving will produce.
      fuelAllocations: s.fuelAllocations
        .filter(row => row.liters.trim() !== '')
        .map(row => ({
          liters: Number(row.liters) || 0,
          unitPrice: row.unitPrice && Number(row.unitPrice) > 0 ? Number(row.unitPrice) : null,
        })),
      carrierType: s.carrierType,
      externalFreightCost: s.externalFreightCost ? Number(s.externalFreightCost) : 0,
      driverSalary: s.driverSalary ? Number(s.driverSalary) : 0,
      twoPointDeliveryBonus: Number(s.twoPointDeliveryBonus) || 0,
      vehicleShiftAllowance: Number(s.vehicleShiftAllowance) || 0,
      customerCommission: Number(s.customerCommission) || 0,
    });

    // Legacy-freeze mirror (backend applyCommittedLegacyFuelFreeze): a
    // committed trip with zero fuel snapshots keeps its stored liters and
    // cost; the delta propagates into totalCost / grossProfit so the panel
    // shows the saved P&L instead of a 0-sentinel recost.
    if (fuelRates.frozenLegacy && existingTrip) {
      const storedLiters = Math.round(Number(existingTrip.fuelLiters) || 0);
      const storedCost = Math.round(Number(existingTrip.totalFuelCost) || 0);
      const delta = storedCost - computed.totalFuelCost;
      return {
        ...computed,
        totalFuelLiters: storedLiters,
        totalFuelCost: storedCost,
        totalCost: computed.totalCost + delta,
        grossProfit: computed.grossProfit - delta,
      };
    }
    return computed;
  }, [
    legs, s.fuelMode, s.fuelLitersOverride, s.fuelSupplementLiters,
    fuelRates, existingTrip, isMountainRoute, roadAllowanceBaseApplied,
    s.fuelActualUnitPrice, s.tollsDiscount, s.tollsAddition, s.tollsStations,
    tollPerStationApplied, returnCargoBonusApplied, s.hasReturnCargo, s.revenue,
    s.vatRate, s.fuelAllocations, s.carrierType, s.externalFreightCost,
    s.driverSalary, s.twoPointDeliveryBonus, s.vehicleShiftAllowance, s.customerCommission,
  ]);


  const requiredProgress = useMemo(() => {
    return requiredTripFieldProgress({
      customerId: s.customerId,
      routeId: s.routeId,
      carrierType: s.carrierType,
      externalCarrierId: s.externalCarrierId,
      externalFreightCost: s.externalFreightCost,
      externalPlateNumber: s.externalPlateNumber,
      truckId: s.truckId,
      trailerType: s.trailerType,
      driverId: s.driverId,
      cargoTypeId: s.cargoTypeId,
      plannedContainerTypeId: s.plannedContainerTypeId,
      containerRows: s.containerRows.map(row => ({
        containerTypeId: row.containerTypeId === '' ? null : row.containerTypeId,
      })),
      departureDate: s.departureDate,
    });
  }, [
    s.customerId, s.routeId, s.carrierType, s.truckId, s.trailerType, s.driverId,
    s.cargoTypeId, s.plannedContainerTypeId, s.containerRows, s.departureDate,
    s.externalCarrierId, s.externalFreightCost, s.externalPlateNumber,
  ]);
  const requiredFieldsFilled = requiredProgress.filled;
  const totalRequiredFields = requiredProgress.total;

  const completionStatus = useMemo((): CompletionStatus => {
    const fuelRevenueChecks = [
      !!s.fuelMode,
      !!s.fuelSupplementLiters,
      !!s.fuelSupplementReason,
      s.fuelAllocations.some(allocation => allocation.liters.trim() !== ''),
      !!s.tollsAddition,
      !!s.tollsDiscount,
      !!s.tollsStations,
      !!s.driverSalary,
      !!s.revenue,
    ];
    const imageChecks = [s.notes.trim() !== '', photoUrls.length > 0];

    return {
      // Required fields only: the optional customer reference used to add a
      // phantom point, so the row could read "8/7" and count as complete while a
      // required field was still empty.
      mainInfo: requiredFieldsFilled,
      journey: legs.length,
      fuelRevenue: fuelRevenueChecks.filter(Boolean).length,
      fuelRevenueTotal: fuelRevenueChecks.length,
      images: imageChecks.filter(Boolean).length,
      imagesTotal: imageChecks.length,
    };
  }, [
    requiredFieldsFilled,
    legs.length,
    s.fuelMode,
    s.fuelSupplementLiters,
    s.fuelSupplementReason,
    s.fuelAllocations,
    s.tollsAddition,
    s.tollsDiscount,
    s.tollsStations,
    s.driverSalary,
    s.revenue,
    s.notes,
    photoUrls,
  ]);

  const hasOptionalData = useMemo(
    () =>
      legs.some((l) => l.km.trim() !== "") ||
      (s.fuelMode === FuelMode.FLAT_RATE && s.fuelLitersOverride.trim() !== "") ||
      s.fuelSupplementLiters.trim() !== "" ||
      s.fuelSupplementReason.trim() !== "" ||
      s.fuelAllocations.some(allocation => allocation.liters.trim() !== "") ||
      s.tollsDiscount.trim() !== "" ||
      s.tollsAddition.trim() !== "" ||
      s.tollsStations.trim() !== "" ||
      s.hasReturnCargo ||
      s.driverSalary.trim() !== "" ||
      s.revenue.trim() !== "" ||
      s.notes.trim() !== "" ||
      photoUrls.length > 0,
    [
      legs, s.fuelMode, s.fuelLitersOverride, s.fuelSupplementLiters,
      s.fuelSupplementReason, s.tollsDiscount, s.tollsAddition, s.tollsStations,
      s.fuelAllocations, s.hasReturnCargo, s.driverSalary, s.revenue, s.notes, photoUrls,
    ],
  );

  const { handleSubmit, createdTripId } = useTripFormSubmit({ state: s, isEditMode, existingTrip, legs, hasOptionalData, photoUrls, flushPendingContainerPhotos });

  return {
    legs, addLeg, removeLeg, updateLeg,
    photoUrls, uploading, uploadPhotos, removePhoto,
    uploadContainerPhoto, revokeRowPhotos, revokeContainerPhoto,
    suggestedPrice,
    estimatedFuelCost,
    estimatedTollCost,
    estimatedProfit,
    completionStatus,
    requiredFieldsFilled,
    totalRequiredFields,
    handleSubmit,
    createdTripId,
    selectedRouteData,
    driverBaseSalary,
    totals,
    fuelFrozenLegacy: fuelRates.frozenLegacy,
    roadAllowanceBaseApplied,
    tollPerStationApplied,
    returnCargoBonusApplied,
    twoPointDeliveryDefault: roadConfig?.twoPointDeliveryBonus ? Number(roadConfig.twoPointDeliveryBonus) : undefined,
    vehicleShiftDefault: roadConfig?.vehicleShiftDefault ? Number(roadConfig.vehicleShiftDefault) : undefined,
  };
}
