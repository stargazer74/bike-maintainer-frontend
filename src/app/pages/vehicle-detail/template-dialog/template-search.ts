import { VehicleTemplateSummaryResponse, VehicleType } from '../../../api-client';

export interface TemplateSearchParams {
  make: string;
  type: VehicleType;
  model: string;
  modelYear?: number;
}

/**
 * Search parameters for "is there a template for this vehicle": only with a make of at least two characters and a
 * model. Shared by the hint in the vehicle form and the offer after creating, so both always agree.
 */
export function templateSearchParams(vehicle: {
  make?: string | null;
  model?: string | null;
  type: VehicleType;
  modelYear?: number | null;
}): TemplateSearchParams | null {
  const make = vehicle.make?.trim() ?? '';
  const model = vehicle.model?.trim() ?? '';
  if (make.length < 2 || !model) {
    return null;
  }
  return {
    make,
    type: vehicle.type,
    model,
    modelYear: typeof vehicle.modelYear === 'number' ? vehicle.modelYear : undefined,
  };
}

export interface RankedTemplateHit {
  readonly hit: VehicleTemplateSummaryResponse;
  /** The template has the vehicle's type and its year range contains the model year (or the vehicle has none). */
  readonly fits: boolean;
}

/**
 * Orders the hits of a manual search for one vehicle: templates that fit its type and model year first, the rest
 * after them; within each group the API order (make, model, year) is kept.
 */
export function rankTemplateHits(
  hits: readonly VehicleTemplateSummaryResponse[],
  vehicle: { type: VehicleType; modelYear?: number | null },
): RankedTemplateHit[] {
  const ranked = hits.map((hit) => ({ hit, fits: fitsVehicle(hit, vehicle) }));
  return [...ranked.filter((r) => r.fits), ...ranked.filter((r) => !r.fits)];
}

function fitsVehicle(
  hit: VehicleTemplateSummaryResponse,
  vehicle: { type: VehicleType; modelYear?: number | null },
): boolean {
  if (hit.type !== vehicle.type) {
    return false;
  }
  const year = vehicle.modelYear;
  if (typeof year !== 'number') {
    return true;
  }
  return year >= hit.yearFrom && (hit.yearTo == null || year <= hit.yearTo);
}
