jest.mock('../src/config/db', () => ({ execute: jest.fn() }));

const pool = require('../src/config/db');
const {
  getSiteMaintenance,
  assertClientSiteOpen,
  updateSiteMaintenance,
  MAINTENANCE_MESSAGE,
} = require('../src/services/maintenanceSettingsService');

beforeEach(() => {
  jest.clearAllMocks();
});

test('maintenance is off when the setting is missing', async () => {
  pool.execute.mockResolvedValueOnce([[]]);

  await expect(getSiteMaintenance()).resolves.toEqual({
    maintenanceMode: false,
    message: '',
  });
});

test('client actions are blocked while the site is under maintenance', async () => {
  pool.execute.mockResolvedValueOnce([[{ setting_value: '1' }]]);

  await expect(assertClientSiteOpen()).rejects.toMatchObject({
    status: 503,
    message: MAINTENANCE_MESSAGE,
  });
  expect(MAINTENANCE_MESSAGE).toBe("The site is under maintenance. Please contact us on What's App.");
});

test('turning maintenance on stores the setting', async () => {
  pool.execute
    .mockResolvedValueOnce([{ affectedRows: 1 }])
    .mockResolvedValueOnce([[{ setting_value: '1' }]]);

  await expect(updateSiteMaintenance(true)).resolves.toEqual({
    maintenanceMode: true,
    message: "The site is under maintenance. Please contact us on What's App.",
  });
  expect(pool.execute.mock.calls[0][1]).toEqual(['site_maintenance', '1']);
});
