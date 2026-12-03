import {
  VehicleTemplateSourceQuality,
  VehicleTemplateSummaryResponse,
  VehicleType,
} from '../../../api-client';
import { rankTemplateHits } from './template-search';

function hit(
  id: string,
  type: VehicleType,
  yearFrom: number,
  yearTo?: number,
): VehicleTemplateSummaryResponse {
  return {
    id,
    type,
    make: 'Simson',
    model: id,
    yearFrom,
    yearTo,
    taskCount: 1,
    sourceQuality: VehicleTemplateSourceQuality.Manufacturer,
  };
}

describe('rankTemplateHits', () => {
  const s51 = hit('s51', VehicleType.Motorcycle, 1980, 1990);
  const kr51 = hit('kr51', VehicleType.Scooter, 1964, 1977);
  const kr512 = hit('kr51-2', VehicleType.Scooter, 1980, 1986);
  const open = hit('open', VehicleType.Scooter, 2000);

  it('puts hits with the vehicle type and model year first and keeps the API order within each group', () => {
    const ranked = rankTemplateHits([s51, kr51, kr512, open], {
      type: VehicleType.Scooter,
      modelYear: 1982,
    });
    expect(ranked.map((r) => [r.hit.id, r.fits])).toEqual([
      ['kr51-2', true],
      ['s51', false],
      ['kr51', false],
      ['open', false],
    ]);
  });

  it('treats an open year range as reaching up to today', () => {
    const ranked = rankTemplateHits([open], { type: VehicleType.Scooter, modelYear: 2024 });
    expect(ranked[0].fits).toBe(true);
  });

  it('only compares the type when the vehicle has no model year', () => {
    const ranked = rankTemplateHits([s51, kr51], { type: VehicleType.Scooter, modelYear: null });
    expect(ranked.map((r) => [r.hit.id, r.fits])).toEqual([
      ['kr51', true],
      ['s51', false],
    ]);
  });

  it('marks nothing when the type differs', () => {
    expect(
      rankTemplateHits([kr51], { type: VehicleType.Motorcycle, modelYear: 1970 })[0].fits,
    ).toBe(false);
  });
});
