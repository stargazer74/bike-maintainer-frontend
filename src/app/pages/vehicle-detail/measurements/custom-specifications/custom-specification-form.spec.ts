import {
  customSpecificationErrors,
  emptyCustomDraft,
  targetText,
  toCustomDraft,
  toCustomRequest,
} from './custom-specification-form';
import '../../../../i18n/i18n.config';

describe('custom specification form', () => {
  const valid = { ...emptyCustomDraft(), name: 'Elektrodenabstand', unit: 'mm', max: 0.7 };

  it('needs a name and a unit, both within their length', () => {
    expect(customSpecificationErrors(valid, [])).toEqual({});
    expect(customSpecificationErrors({ ...valid, name: '  ', unit: '' }, [])).toEqual({
      name: 'customSpecification.errors.nameRequired',
      unit: 'customSpecification.errors.unitRequired',
    });
    expect(
      customSpecificationErrors({ ...valid, name: 'x'.repeat(101), unit: 'y'.repeat(21) }, []),
    ).toEqual({
      name: 'customSpecification.errors.nameLength',
      unit: 'customSpecification.errors.unitLength',
    });
  });

  it('needs at least one limit, either one is enough', () => {
    expect(customSpecificationErrors({ ...valid, min: null, max: null }, []).min).toBe(
      'customSpecification.errors.limitRequired',
    );
    expect(customSpecificationErrors({ ...valid, min: 0, max: null }, [])).toEqual({});
    expect(customSpecificationErrors({ ...valid, min: null, max: -25 }, [])).toEqual({});
  });

  it('refuses the name of another active target value, case ignored', () => {
    expect(customSpecificationErrors(valid, ['ELEKTRODENABSTAND']).name).toBe(
      'customSpecification.errors.nameTaken',
    );
  });

  it('checks the limits: three decimals, within the range, minimum not above maximum', () => {
    expect(customSpecificationErrors({ ...valid, min: -25.5, max: 0 }, [])).toEqual({});
    expect(customSpecificationErrors({ ...valid, min: 0.1234 }, []).min).toBe(
      'measurements.errors.decimals3',
    );
    expect(customSpecificationErrors({ ...valid, max: 100000 }, []).max).toBe(
      'measurements.errors.range',
    );
    expect(customSpecificationErrors({ ...valid, min: 2, max: 1 }, []).min).toBe(
      'specification.errors.minAboveMax',
    );
  });

  it('trims the texts and leaves empty fields out of the request', () => {
    expect(toCustomRequest({ ...valid, name: ' Leerlauf ', unit: ' U/min ', min: 1100 })).toEqual({
      name: 'Leerlauf',
      unit: 'U/min',
      min: 1100,
      max: 0.7,
      taskId: undefined,
    });
  });

  it('copies a stored target value for editing', () => {
    expect(
      toCustomDraft({
        id: 3,
        name: 'Frostschutz',
        unit: '°C',
        max: -25,
        taskId: 9,
        sortOrder: 0,
        archived: false,
      }),
    ).toEqual({ name: 'Frostschutz', unit: '°C', min: null, max: -25, taskId: 9 });
  });

  it('describes the limits in the language of the locale', () => {
    expect(targetText({ min: 0.6, max: 0.7, unit: 'mm' }, 'de-DE')).toEqual({
      key: 'customSpecification.targetRange',
      params: { min: '0,6', max: '0,7', unit: 'mm' },
    });
    expect(targetText({ min: 1100, unit: 'rpm' }, 'en-GB')).toEqual({
      key: 'customSpecification.targetMin',
      params: { value: '1,100', unit: 'rpm' },
    });
    expect(targetText({ max: -25, unit: '°C' }, 'de-DE').key).toBe('customSpecification.targetMax');
    expect(targetText({ unit: 'l' }, 'de-DE')).toEqual({
      key: 'customSpecification.noTarget',
      params: { unit: 'l' },
    });
  });
});
