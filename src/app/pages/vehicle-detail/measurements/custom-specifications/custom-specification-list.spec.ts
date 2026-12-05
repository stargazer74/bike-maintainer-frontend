import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import {
  CustomSpecificationResponse,
  MaintenanceTaskResponse,
  MaintenanceTaskStatus,
} from '../../../../api-client';
import { translocoTesting } from '../../../../i18n/testing';
import '../../../../i18n/i18n.config';
import { CustomSpecificationList } from './custom-specification-list';

const URL = 'http://localhost/api/v1/vehicles/7/custom-specifications';

const TASKS: MaintenanceTaskResponse[] = [
  {
    id: 5,
    vehicleId: 7,
    name: 'Zündung prüfen',
    oneTime: false,
    active: true,
    status: MaintenanceTaskStatus.Ok,
  },
  {
    id: 6,
    vehicleId: 7,
    name: 'Alt',
    oneTime: false,
    active: false,
    status: MaintenanceTaskStatus.Ok,
  },
];

function spec(
  id: number,
  name: string,
  values: Partial<CustomSpecificationResponse> = {},
): CustomSpecificationResponse {
  return { id, name, unit: 'mm', sortOrder: id, archived: false, ...values };
}

const STORED = [
  spec(1, 'Elektrodenabstand', { min: 0.6, max: 0.7, taskId: 5 }),
  spec(2, 'Frostschutz', { unit: '°C', max: -25 }),
  spec(3, 'Alter Wert', { archived: true }),
];

@Component({
  imports: [CustomSpecificationList],
  template: `<app-custom-specification-list
    [vehicleId]="7"
    [tasks]="tasks"
    (changed)="changes.set(changes() + 1)"
  />`,
})
class Host {
  readonly tasks = TASKS;
  readonly changes = signal(0);
}

describe('CustomSpecificationList', () => {
  let fixture: ComponentFixture<Host>;
  let httpMock: HttpTestingController;

  async function create(stored: CustomSpecificationResponse[] = STORED): Promise<void> {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClientTesting()],
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    fixture.autoDetectChanges();
    await flushList(stored);
  }

  /** Answers the (re)load of the list, archived ones included. */
  async function flushList(stored: CustomSpecificationResponse[]): Promise<void> {
    const request = await next('GET', URL);
    expect(request.request.params.get('includeArchived')).toBe('true');
    request.flush(stored);
    await fixture.whenStable();
  }

  async function next(method: string, url: string): Promise<TestRequest> {
    let request: TestRequest | undefined;
    await vi.waitFor(() => {
      request = httpMock.expectOne((req) => req.method === method && req.url === url);
    });
    return request!;
  }

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    httpMock.verify();
  });

  function page(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function button(label: string): HTMLButtonElement {
    const found = [...page().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === label || b.textContent!.trim().endsWith(label),
    );
    if (!found) {
      throw new Error(`No button ${label}`);
    }
    return found;
  }

  async function click(label: string): Promise<void> {
    button(label).click();
    await fixture.whenStable();
  }

  async function type(id: string, value: string): Promise<void> {
    const input = page().querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function choose(id: string, index: number): Promise<void> {
    const select = page().querySelector<HTMLSelectElement>(`#${id}`)!;
    select.value = select.options[index].value;
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  async function confirm(): Promise<void> {
    const dialogRef = TestBed.inject(MatDialog).openDialogs[0];
    dialogRef.componentRef!.changeDetectorRef.detectChanges();
    document.querySelector<HTMLButtonElement>('.confirm-dialog__confirm')!.click();
    await fixture.whenStable();
  }

  function names(): string[] {
    return [...page().querySelectorAll('.custom-spec__name')].map((n) => n.textContent!.trim());
  }

  it('lists the active target values with limits and task, the archived ones folded away', async () => {
    await create();

    expect(names()).toEqual(['Elektrodenabstand', 'Frostschutz']);
    expect(page().textContent).toContain('Soll 0,6–0,7 mm');
    expect(page().textContent).toContain('bei „Zündung prüfen“');
    expect(page().textContent).toContain('max. -25 °C');
    expect(button('Elektrodenabstand nach oben').disabled).toBe(true);
    expect(button('Frostschutz nach unten').disabled).toBe(true);

    await click('Archiviert (1)');

    expect(names()).toEqual(['Elektrodenabstand', 'Frostschutz', 'Alter Wert']);
  });

  it('says so when there are none yet', async () => {
    await create([]);

    expect(page().textContent).toContain('Noch keine eigenen Sollwerte.');
  });

  it('creates a target value with limits and an active task, then reloads', async () => {
    await create();
    await click('Eigenen Sollwert hinzufügen');

    // Only active tasks can be chosen.
    const options = [...page().querySelectorAll('#custom-spec-task option')].map((o) =>
      o.textContent!.trim(),
    );
    expect(options).toEqual(['Keine Aufgabe', 'Zündung prüfen']);
    await type('custom-spec-name', ' Leerlaufdrehzahl ');
    await type('custom-spec-unit', 'U/min');
    await type('custom-spec-min', '1100');
    await choose('custom-spec-task', 1);
    await click('Sollwert speichern');

    const request = await next('POST', URL);
    expect(request.request.body).toEqual({
      name: 'Leerlaufdrehzahl',
      unit: 'U/min',
      min: 1100,
      taskId: 5,
    });
    request.flush(spec(4, 'Leerlaufdrehzahl'), { status: 201, statusText: 'Created' });
    await flushList([...STORED, spec(4, 'Leerlaufdrehzahl')]);

    expect(names()).toContain('Leerlaufdrehzahl');
    expect(page().querySelector('#custom-spec-name')).toBeNull();
    expect(fixture.componentInstance.changes()).toBe(1);
  });

  it('tells when the name brought back an archived target value', async () => {
    await create();
    await click('Eigenen Sollwert hinzufügen');
    await type('custom-spec-name', 'Alter Wert');
    await type('custom-spec-unit', 'mm');
    await type('custom-spec-max', '1');
    await click('Sollwert speichern');

    (await next('POST', URL)).flush(spec(3, 'Alter Wert'), { status: 200, statusText: 'OK' });
    await flushList(STORED.map((s) => ({ ...s, archived: false })));

    expect(page().textContent).toContain('„Alter Wert“ war archiviert');
  });

  it('does not send a target value without name or with a taken name', async () => {
    await create();
    await click('Eigenen Sollwert hinzufügen');
    await type('custom-spec-unit', 'mm');
    await click('Sollwert speichern');

    expect(page().textContent).toContain('Bitte eine Bezeichnung eingeben.');
    await type('custom-spec-name', 'frostschutz');
    expect(page().textContent).toContain('Diese Bezeichnung gibt es bei diesem Fahrzeug schon.');
    httpMock.expectNone((req) => req.method === 'POST');

    await click('Abbrechen');
    expect(page().querySelector('#custom-spec-name')).toBeNull();
  });

  it('shows the limit of 50 the backend answers with', async () => {
    await create();
    await click('Eigenen Sollwert hinzufügen');
    await type('custom-spec-name', 'Neu');
    await type('custom-spec-unit', 'mm');
    await type('custom-spec-max', '1');
    await click('Sollwert speichern');

    (await next('POST', URL)).flush(
      { status: 409, code: 'CUSTOM_SPECIFICATION_LIMIT' },
      { status: 409, statusText: 'Conflict' },
    );
    await flushList(STORED);

    expect(page().textContent).toContain('höchstens 50 eigene Sollwerte');
    expect(fixture.componentInstance.changes()).toBe(0);
  });

  it('disables adding once 50 are active', async () => {
    await create(Array.from({ length: 50 }, (_, i) => spec(i + 1, `Wert ${i + 1}`)));

    expect(button('Eigenen Sollwert hinzufügen').disabled).toBe(true);
  });

  it('changes a target value in place', async () => {
    await create();
    await click('Frostschutz bearbeiten');

    expect(page().querySelector<HTMLInputElement>('#custom-spec-max')!.value).toBe('-25');
    await type('custom-spec-max', '-30');
    await click('Sollwert speichern');

    const request = await next('PUT', `${URL}/2`);
    expect(request.request.body).toEqual({ name: 'Frostschutz', unit: '°C', max: -30 });
    request.flush(spec(2, 'Frostschutz', { unit: '°C', max: -30 }));
    await flushList(STORED);
  });

  it('asks before deleting and tells when the target value was archived instead', async () => {
    await create();
    await click('Elektrodenabstand löschen');
    await confirm();

    const request = await next('DELETE', `${URL}/1`);
    request.flush(spec(1, 'Elektrodenabstand', { archived: true }), {
      status: 200,
      statusText: 'OK',
    });
    await flushList(STORED);

    expect(page().textContent).toContain(
      '„Elektrodenabstand“ hat Messwerte und wurde deshalb archiviert',
    );
  });

  it('moves a target value down by sending the new order', async () => {
    await create();
    await click('Elektrodenabstand nach unten');

    const request = await next('PUT', `${URL}/order`);
    expect(request.request.body).toEqual({ ids: [2, 1] });
    request.flush([]);
    await flushList(STORED);
  });

  it('restores an archived target value', async () => {
    await create();
    await click('Archiviert (1)');
    await click('Alter Wert wiederherstellen');

    (await next('POST', `${URL}/3/restore`)).flush(spec(3, 'Alter Wert'));
    await flushList(STORED);

    expect(fixture.componentInstance.changes()).toBe(1);
  });

  it('reports a failed load', async () => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClientTesting()],
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    fixture.autoDetectChanges();
    (await next('GET', URL)).flush('x', { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(page().textContent).toContain('konnten nicht geladen werden');
  });
});
