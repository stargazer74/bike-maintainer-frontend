import { expect } from '@playwright/test';
import type { DataTable } from 'playwright-bdd';
import {
  AccessStatus,
  type MaintenanceLogRequest,
  OperatingMode,
  VehicleType,
} from '../../src/app/api-client/model/models';
import { Given, Then } from '../support/fixtures';

/** Default password of seeded accounts; meets the backend rules (10–72 characters). */
export const DEFAULT_PASSWORD = 'Kette-und-Ritzel-42';

// ---- state of the fake backend -----------------------------------------------------------------

Given('the app runs in {word} mode', ({ backend }, mode: string) => {
  backend.mode = mode === 'household' ? OperatingMode.Household : OperatingMode.Portal;
});

Given('an account {string} exists', ({ backend }, email: string) => {
  backend.addAccount(email, DEFAULT_PASSWORD);
});

Given(
  'an account {string} with password {string} exists',
  ({ backend }, email: string, password: string) => {
    backend.addAccount(email, password);
  },
);

Given('an unverified account {string} exists', ({ backend }, email: string) => {
  backend.addAccount(email, DEFAULT_PASSWORD, { emailVerified: false });
});

Given('I am logged in as {string}', ({ backend }, email: string) => {
  if (!backend.accounts.some((account) => account.user.email === email)) {
    backend.addAccount(email, DEFAULT_PASSWORD);
  }
  backend.logIn(email);
});

Given('I am logged in as {string} with expired access', ({ backend }, email: string) => {
  backend.addAccount(email, DEFAULT_PASSWORD, { accessStatus: AccessStatus.Expired });
  backend.logIn(email);
});

Given('the household has the profiles:', ({ backend }, table: DataTable) => {
  for (const [name] of table.raw()) {
    backend.addProfile(name);
  }
});

Given('the vehicle {string} is made by {string}', ({ backend }, name: string, make: string) => {
  const vehicle = backend.vehicles.find((v) => v.name === name);
  if (!vehicle) {
    throw new Error(`Unknown vehicle "${name}"`);
  }
  vehicle.make = make;
});

Given(
  'a motorcycle {string} with {int} km exists',
  ({ backend }, name: string, mileage: number) => {
    backend.addVehicle({
      name,
      type: VehicleType.Motorcycle,
      modelYear: 2022,
      firstRegistrationDate: '2022-03-01',
      currentMileage: mileage,
    });
  },
);

Given(
  'the vehicle {string} has the task {string} every {int} km',
  ({ backend }, vehicle: string, task: string, intervalKm: number) => {
    backend.addTask(backend.vehicleByName(vehicle).id, { name: task, intervalKm });
  },
);

Given(
  'the vehicle {string} has the task {string} every {int} km, last done at {int} km on {string}',
  (
    { backend },
    vehicle: string,
    task: string,
    intervalKm: number,
    mileage: number,
    date: string,
  ) => {
    const vehicleId = backend.vehicleByName(vehicle).id;
    const created = backend.addTask(vehicleId, { name: task, intervalKm });
    backend.addLog(vehicleId, {
      performedAt: date,
      mileageAtPerformed: mileage,
      performedTaskIds: [created.id],
    });
  },
);

Given(
  'a vehicle template for {string} {string} exists with the tasks:',
  ({ backend }, make: string, model: string, table: DataTable) => {
    backend.addTemplate(
      make,
      model,
      table.raw().map(([name, intervalKm]) => [name, Number(intervalKm)]),
    );
  },
);

Given(
  'a {word} template for {string} {string} from {int} to {int} exists',
  ({ backend }, kind: string, make: string, model: string, from: number, to: number) => {
    const type = kind === 'scooter' ? VehicleType.Scooter : VehicleType.Motorcycle;
    backend.addTemplate(make, model, [['Getriebeöl', 8000]], type, { from, to });
  },
);

Given(
  'the vehicle {string} has the task {string} from the template',
  ({ backend }, vehicle: string, task: string) => {
    const created = backend.addTask(backend.vehicleByName(vehicle).id, { name: task });
    const key = backend.templates.flatMap((t) => t.tasks).find((t) => t.name === task)?.key;
    Object.assign(created, { templateKey: key });
  },
);

// ---- what the app sent ---------------------------------------------------------------------------

Then(
  'the backend received a registration for {string} in language {string}',
  ({ backend }, email: string, language: string) => {
    expect(backend.registrations).toEqual([{ email, language }]);
  },
);

Then('the backend received no registration', ({ backend }) => {
  expect(backend.registrations).toEqual([]);
});

Then('the account language was saved as {string}', async ({ backend }, language: string) => {
  await expect
    .poll(() => backend.lastRequest('PATCH', '/api/v1/auth/me')?.body)
    .toEqual({ language });
});

Then(
  'the backend stored a maintenance log for {string} at {int} km with the task {string}',
  ({ backend }, vehicle: string, mileage: number, taskName: string) => {
    const vehicleId = backend.vehicleByName(vehicle).id;
    const task = backend.tasks.find((t) => t.vehicleId === vehicleId && t.name === taskName);
    const log = backend.logs.find(
      (l) => l.vehicleId === vehicleId && l.mileageAtPerformed === mileage,
    );
    expect(task, `task ${taskName}`).toBeDefined();
    expect(log?.performedTaskIds).toEqual([task!.id]);
  },
);

Then(
  'the maintenance log was sent with the measured value {float} for {string}',
  async ({ backend }, value: number, name: string) => {
    const specification = backend.customSpecifications.find((spec) => spec.name === name);
    expect(specification, `target value ${name}`).toBeDefined();
    await expect
      .poll(
        () =>
          (
            backend.lastRequest('POST', '/api/v1/vehicles/*/maintenance-logs')?.body as
              MaintenanceLogRequest | undefined
          )?.measurements?.customMeasurements,
      )
      .toEqual([{ customSpecificationId: specification!.id, value }]);
  },
);
