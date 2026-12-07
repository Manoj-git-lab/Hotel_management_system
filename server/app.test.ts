import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';

let baseUrl = '';
let server: http.Server;
let resetDb: () => void;

function isoFuture(daysFromToday: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + daysFromToday);
  return dt.toISOString().slice(0, 10);
}

async function api<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; token?: string; body?: unknown; rawBody?: string } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.rawBody !== undefined ? options.rawBody : options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

async function loginAs(email: string, password = 'StayEase@123'): Promise<string> {
  const res = await api<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200);
  assert.ok(res.data.token);
  return res.data.token;
}

before(async () => {
  process.env.STAYEASE_DB_PATH = ':memory:';
  process.env.STAYEASE_SKIP_LISTEN = '1';
  process.env.STAYEASE_DISABLE_RATE_LIMIT = '1';

  const dbMod = await import('./db');
  const serverMod = await import('../server');
  resetDb = dbMod.resetDbForTests;
  resetDb();

  const app = serverMod.createExpressApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
  if (resetDb) resetDb();
});

test('health, security headers, malformed JSON 400, and invalid ID 400 handling', async () => {
  const rawHealth = await fetch(`${baseUrl}/api/health`);
  assert.equal(rawHealth.status, 200);
  assert.equal(rawHealth.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(rawHealth.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(rawHealth.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.match(rawHealth.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.match(rawHealth.headers.get('content-security-policy') || '', /object-src 'none'/);
  assert.equal(rawHealth.headers.get('x-frame-options'), null);
  assert.equal(rawHealth.headers.get('x-powered-by'), null);

  const missingApi = await api<{ error: string }>('/api/does-not-exist');
  assert.equal(missingApi.status, 404);
  assert.match(missingApi.data.error, /not found/i);

  const badJson = await api<{ error: string }>('/api/auth/login', {
    method: 'POST',
    rawBody: '{"email": "broken"',
  });
  assert.equal(badJson.status, 400);
  assert.match(badJson.data.error, /Invalid JSON/);

  const badHotelId = await api<{ error: string }>('/api/hotels/not-an-id');
  assert.equal(badHotelId.status, 400);
});

test('partner application submits pending property and admin approves it to go live', async () => {
  const appRes = await api<{ id: number; message: string }>('/api/public/hotel-applications', {
    method: 'POST',
    body: {
      name: 'Kochi Backwater Pavilion',
      city: 'Kochi',
      address: '12 Marine Promenade, Fort Kochi',
      star_rating: 4,
      phone: '+91 98765 00112',
      email: 'desk@kochibackwater.com',
      description: 'Waterfront heritage retreat overlooking the Arabian Sea.',
    },
  });
  assert.equal(appRes.status, 201);
  assert.ok(appRes.data.id > 0);

  // Pending property is NOT visible on public landing yet
  const publicBefore = await api<{ hotels: { id: number; name: string }[] }>('/api/public/landing');
  assert.equal(publicBefore.status, 200);
  assert.equal(publicBefore.data.hotels.some((h) => h.id === appRes.data.id), false);

  // Admin approves the property
  const adminToken = await loginAs('admin@stayease.com');
  const approveRes = await api<{ message: string }>(`/api/admin/hotels/${appRes.data.id}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'active' },
  });
  assert.equal(approveRes.status, 200);

  // Now visible on public landing
  const publicAfter = await api<{ hotels: { id: number; name: string }[] }>('/api/public/landing');
  assert.equal(publicAfter.data.hotels.some((h) => h.id === appRes.data.id), true);
});

test('enforces authentication, role RBAC, and hotel tenant isolation', async () => {
  const unauth = await api('/api/admin/dashboard');
  assert.equal(unauth.status, 401);

  const guestToken = await loginAs('arjun.mehta@example.com');
  const mgrHorizonToken = await loginAs('manager.horizon@stayease.com');

  const guestOnAdmin = await api('/api/admin/dashboard', { token: guestToken });
  assert.equal(guestOnAdmin.status, 403);

  const guestOnManager = await api('/api/manager/dashboard', { token: guestToken });
  assert.equal(guestOnManager.status, 403);

  // Manager of Hotel 2 cannot manage Hotel 1's bookings or rooms
  const mgrAzureToken = await loginAs('manager.azure@stayease.com');
  const azureBookings = await api<{ bookings: { id: number }[] }>('/api/manager/bookings', { token: mgrAzureToken });
  assert.equal(azureBookings.status, 200);
  assert.ok(azureBookings.data.bookings.length > 0);

  const crossTenantConfirm = await api(`/api/manager/bookings/${azureBookings.data.bookings[0].id}/confirm`, {
    method: 'POST',
    token: mgrHorizonToken,
  });
  assert.equal(crossTenantConfirm.status, 400);
});

test('end-to-end stay lifecycle: guest atomic booking -> double-booking block -> check-in -> check-out auto-dispatch -> housekeeping available & maintenance', async () => {
  const adminToken = await loginAs('admin@stayease.com');
  const mgrToken = await loginAs('manager.azure@stayease.com');
  const hkToken = await loginAs('hk.ravi@stayease.com');

  // Register a fresh guest account
  const regRes = await api<{ token: string; user: { id: number; email: string } }>('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Vikram Rao',
      email: 'vikram.rao@example.com',
      phone: '+91 98111 22334',
      password: 'Password@123',
    },
  });
  assert.equal(regRes.status, 201);
  const guestToken = regRes.data.token;

  // Update guest account profile and password via /api/account/*
  const profRes = await api<{ message: string }>('/api/account/profile', {
    method: 'PATCH',
    token: guestToken,
    body: { full_name: 'Vikram K. Rao', phone: '+91 98111 22335' },
  });
  assert.equal(profRes.status, 200);

  // Manager creates an isolated single-room category + 1 physical room to verify exact atomic inventory + double-booking block
  const rtRes = await api('/api/manager/room-types', {
    method: 'POST',
    token: mgrToken,
    body: {
      name: 'Private Penthouse Villa',
      description: 'Exclusive oceanfront penthouse suite.',
      base_price: 12000,
      capacity: 2,
      bed_type: 'King Bed',
      amenities: 'Plunge Pool, Butler',
    },
  });
  assert.equal(rtRes.status, 201);

  const rtsRes = await api<{ roomTypes: { id: number; name: string }[] }>('/api/manager/room-types', { token: mgrToken });
  const penthouseType = rtsRes.data.roomTypes.find((rt) => rt.name === 'Private Penthouse Villa');
  assert.ok(penthouseType);

  const addRoomRes = await api('/api/manager/rooms', {
    method: 'POST',
    token: mgrToken,
    body: { room_type_id: penthouseType.id, room_number: '999', floor: 9 },
  });
  assert.equal(addRoomRes.status, 201);

  const checkInDate = isoFuture(20);
  const checkOutDate = isoFuture(22);

  // Guest books the single penthouse room
  const book1 = await api<{ booking_code: string; room_number: string; total_amount: number }>('/api/guest/bookings', {
    method: 'POST',
    token: guestToken,
    body: {
      hotel_id: 1,
      room_type_id: penthouseType.id,
      check_in_date: checkInDate,
      check_out_date: checkOutDate,
      num_guests: 2,
      special_requests: 'Airport pickup requested',
    },
  });
  assert.equal(book1.status, 201);
  assert.equal(book1.data.room_number, '999');
  assert.equal(book1.data.total_amount, 24000);

  // Overlapping reservation on the same single-room category is rejected with 409 Conflict
  const bookOverlap = await api<{ error: string }>('/api/guest/bookings', {
    method: 'POST',
    token: guestToken,
    body: {
      hotel_id: 1,
      room_type_id: penthouseType.id,
      check_in_date: isoFuture(21),
      check_out_date: isoFuture(23),
      num_guests: 1,
    },
  });
  assert.equal(bookOverlap.status, 409);

  // Manager confirms, checks in, and checks out the booking
  const mgrBookings = await api<{ bookings: { id: number; booking_code: string }[] }>('/api/manager/bookings', { token: mgrToken });
  const targetBooking = mgrBookings.data.bookings.find((b) => b.booking_code === book1.data.booking_code);
  assert.ok(targetBooking);

  const confirmRes = await api(`/api/manager/bookings/${targetBooking.id}/confirm`, { method: 'POST', token: mgrToken });
  assert.equal(confirmRes.status, 200);

  const checkInRes = await api(`/api/manager/bookings/${targetBooking.id}/check-in`, { method: 'POST', token: mgrToken });
  assert.equal(checkInRes.status, 200);

  // Verify room 999 is now occupied
  const roomsAfterIn = await api<{ rooms: { id: number; room_number: string; status: string }[] }>('/api/manager/rooms', {
    token: mgrToken,
  });
  const room999In = roomsAfterIn.data.rooms.find((r) => r.room_number === '999');
  assert.equal(room999In?.status, 'occupied');

  // Check-out marks room dirty AND auto-dispatches a housekeeping task
  const checkOutRes = await api<{ task_dispatched: boolean; assigned_staff: string | null }>(
    `/api/manager/bookings/${targetBooking.id}/check-out`,
    { method: 'POST', token: mgrToken }
  );
  assert.equal(checkOutRes.status, 200);
  assert.equal(checkOutRes.data.task_dispatched, true);

  // Find which Hotel 1 housekeeping staff received the auto-dispatched task
  const hkOverview = await api<{ tasks: { id: number; room_number: string; assigned_to: number; status: string }[] }>(
    '/api/manager/housekeeping',
    { token: mgrToken }
  );
  const autoTask = hkOverview.data.tasks.find((t) => t.room_number === '999' && t.status === 'pending');
  assert.ok(autoTask);

  const assignedHkToken = autoTask.assigned_to === 8 ? hkToken : await loginAs('hk.lakshmi@stayease.com');

  // Staff starts cleaning -> room becomes 'cleaning'
  const startRes = await api(`/api/housekeeping/tasks/${autoTask.id}/start`, {
    method: 'POST',
    token: assignedHkToken,
  });
  assert.equal(startRes.status, 200);

  // Staff completes cleaning with outcome 'available' -> room becomes 'available'
  const completeRes = await api<{ room_status: string }>(`/api/housekeeping/tasks/${autoTask.id}/complete`, {
    method: 'POST',
    token: assignedHkToken,
    body: { staff_remarks: 'Sanitized and ready.', outcome: 'available' },
  });
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.data.room_status, 'available');

  // Manager dispatches a maintenance check and staff flags room 999 for 'maintenance'
  const dispatchMaint = await api('/api/manager/housekeeping/tasks', {
    method: 'POST',
    token: mgrToken,
    body: {
      room_id: room999In!.id,
      staff_id: 8,
      task_type: 'maintenance_check',
      priority: 'urgent',
      notes: 'Inspect balcony door latch',
    },
  });
  assert.equal(dispatchMaint.status, 201);

  const raviDash = await api<{ activeTasks: { id: number; room_number: string }[] }>('/api/housekeeping/dashboard', {
    token: hkToken,
  });
  const maintTask = raviDash.data.activeTasks.find((t) => t.room_number === '999');
  assert.ok(maintTask);

  await api(`/api/housekeeping/tasks/${maintTask.id}/start`, { method: 'POST', token: hkToken });

  // Maintenance outcome requires remarks (4+ chars)
  const badMaintComplete = await api(`/api/housekeeping/tasks/${maintTask.id}/complete`, {
    method: 'POST',
    token: hkToken,
    body: { outcome: 'maintenance', staff_remarks: '' },
  });
  assert.equal(badMaintComplete.status, 400);

  const goodMaintComplete = await api<{ room_status: string }>(`/api/housekeeping/tasks/${maintTask.id}/complete`, {
    method: 'POST',
    token: hkToken,
    body: { outcome: 'maintenance', staff_remarks: 'Balcony latch jammed, needs technician' },
  });
  assert.equal(goodMaintComplete.status, 200);
  assert.equal(goodMaintComplete.data.room_status, 'maintenance');

  // Verify admin search filters see Vikram's booking and account
  const adminUsers = await api<{ users: { email: string }[] }>('/api/admin/users?q=vikram', { token: adminToken });
  assert.equal(adminUsers.status, 200);
  assert.equal(adminUsers.data.users.some((u) => u.email === 'vikram.rao@example.com'), true);

  const adminBookings = await api<{ bookings: { booking_code: string }[] }>(
    `/api/admin/bookings?q=${encodeURIComponent(book1.data.booking_code)}`,
    { token: adminToken }
  );
  assert.equal(adminBookings.status, 200);
  assert.equal(adminBookings.data.bookings.length, 1);
});

test('verifyPassword supports both current salt:hex and legacy scrypt$salt$hex formats', async () => {
  const { scryptSync, randomBytes } = await import('node:crypto');
  const { hashPassword, verifyPassword } = await import('./auth');

  const currentHash = hashPassword('StayEase@123');
  assert.equal(verifyPassword('StayEase@123', currentHash), true);
  assert.equal(verifyPassword('WrongPass@123', currentHash), false);

  const legacySalt = randomBytes(16).toString('hex');
  const legacyHex = scryptSync('StayEase@123', legacySalt, 64).toString('hex');
  const legacyHash = `scrypt$${legacySalt}$${legacyHex}`;
  assert.equal(verifyPassword('StayEase@123', legacyHash), true);
  assert.equal(verifyPassword('WrongPass@123', legacyHash), false);
});

test('ISO compliance endpoints enforce RBAC, verified evidence, and role views', async () => {
  // Public overview exposes all 5 standards + disclaimer
  const pubRes = await api<{
    standards: { code: string }[];
    records: { id: number; standard_code: string; status: string }[];
    disclaimer: string;
  }>('/api/public/compliance');
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.data.standards.length, 5);
  assert.equal(pubRes.data.records.length, 5);
  assert.match(pubRes.data.disclaimer, /does not mean that StayEase or any associated hotel is ISO-certified/);

  const adminToken = await loginAs('admin@stayease.com');
  const mgrToken = await loginAs('manager.azure@stayease.com');
  const guestToken = await loginAs('arjun.mehta@example.com');
  const hkToken = await loginAs('hk.ravi@stayease.com');

  // RBAC isolation: guest & housekeeping cannot access admin or manager compliance mutation endpoints
  const guestAdminForbidden = await api('/api/admin/compliance', { token: guestToken });
  assert.equal(guestAdminForbidden.status, 403);
  const hkMgrForbidden = await api('/api/manager/compliance', { token: hkToken });
  assert.equal(hkMgrForbidden.status, 403);

  // Guest & Housekeeping read their role-tailored compliance views
  const guestComp = await api<{ standards: { code: string }[]; disclaimer: string }>('/api/guest/compliance', {
    token: guestToken,
  });
  assert.equal(guestComp.status, 200);
  assert.equal(guestComp.data.standards.length, 5);

  const hkComp = await api<{ standards: { code: string }[]; records: { standard_code: string }[] }>(
    '/api/housekeeping/compliance',
    { token: hkToken }
  );
  assert.equal(hkComp.status, 200);
  assert.equal(hkComp.data.standards.length, 4);

  // Manager retrieves property-scoped compliance checklist and cannot mark Compliant without verified evidence
  const mgrComp = await api<{ records: { id: number; standard_code: string; status: string }[] }>(
    '/api/manager/compliance',
    { token: mgrToken }
  );
  assert.equal(mgrComp.status, 200);
  const iso14001 = mgrComp.data.records.find((r) => r.standard_code === 'ISO 14001');
  assert.ok(iso14001);

  const unverifiedFail = await api<{ error: string }>(`/api/manager/compliance/${iso14001.id}`, {
    method: 'PUT',
    token: mgrToken,
    body: {
      status: 'compliant',
      checklist_completed: 4,
      evidence_reference: '',
      pending_documentation: 'None',
      recommendations: 'Keep logging waste bins.',
      last_review_date: '2026-12-07',
    },
  });
  assert.equal(unverifiedFail.status, 400);

  const verifiedOk = await api<{ record: { status: string; checklist_completed: number } }>(
    `/api/manager/compliance/${iso14001.id}`,
    {
      method: 'PUT',
      token: mgrToken,
      body: {
        status: 'compliant',
        checklist_completed: 4,
        evidence_reference: 'ECO-14001 Utility & Waste Log #GA-2026-12',
        pending_documentation: 'None',
        recommendations: 'Continue monthly sub-metering audit.',
        last_review_date: '2026-12-07',
        reviewed_by: 'Neha Kapoor',
      },
    }
  );
  assert.equal(verifiedOk.status, 200);
  assert.equal(verifiedOk.data.record.status, 'compliant');
  assert.equal(verifiedOk.data.record.checklist_completed, 4);

  // Admin creates, updates, and deletes a compliance policy document
  const addPolicy = await api<{ policy: { id: number; title: string } }>('/api/admin/compliance/policies', {
    method: 'POST',
    token: adminToken,
    body: {
      standard_code: 'ISO 22000',
      title: 'Banquet Cold Storage Verification Checklist',
      owner_role: 'Hotel Manager',
      doc_status: 'in_progress',
      summary: 'Daily cold-chain and banquet food temperature inspection log.',
    },
  });
  assert.equal(addPolicy.status, 201);

  const patchPolicy = await api(`/api/admin/compliance/policies/${addPolicy.data.policy.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { doc_status: 'verified' },
  });
  assert.equal(patchPolicy.status, 200);

  const delPolicy = await api(`/api/admin/compliance/policies/${addPolicy.data.policy.id}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delPolicy.status, 200);
});

test('session tokens revoke on logout, password change, user suspension, and hotel suspension', async () => {
  const adminToken = await loginAs('admin@stayease.com');

  // Register disposable guest for session lifecycle testing
  const regRes = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Session Audit User',
      email: 'session.audit@example.com',
      phone: '+91 98222 11223',
      password: 'OldPassword@123',
    },
  });
  assert.equal(regRes.status, 201);
  const initialToken = regRes.data.token;
  const userId = regRes.data.user.id;

  // Logout immediately revokes the Bearer token
  const logoutRes = await api('/api/auth/logout', { method: 'POST', token: initialToken });
  assert.equal(logoutRes.status, 200);
  const afterLogoutMe = await api('/api/auth/me', { token: initialToken });
  assert.equal(afterLogoutMe.status, 401);

  // Re-login and change password -> old token invalidated, rotated token remains valid
  const prePwToken = await loginAs('session.audit@example.com', 'OldPassword@123');
  const pwChangeRes = await api<{ token: string; message: string }>('/api/account/password', {
    method: 'PATCH',
    token: prePwToken,
    body: { current_password: 'OldPassword@123', new_password: 'NewPassword@456' },
  });
  assert.equal(pwChangeRes.status, 200);
  assert.ok(pwChangeRes.data.token);

  const staleAfterPw = await api('/api/auth/me', { token: prePwToken });
  assert.equal(staleAfterPw.status, 401);
  const rotatedMe = await api('/api/auth/me', { token: pwChangeRes.data.token });
  assert.equal(rotatedMe.status, 200);

  // Admin suspends user -> token rejected with 403 and remains revoked even after reactivation
  const suspendRes = await api(`/api/admin/users/${userId}/toggle`, { method: 'PATCH', token: adminToken });
  assert.equal(suspendRes.status, 200);
  const whileSuspended = await api('/api/auth/me', { token: pwChangeRes.data.token });
  assert.equal(whileSuspended.status, 403);

  const reactivateRes = await api(`/api/admin/users/${userId}/toggle`, { method: 'PATCH', token: adminToken });
  assert.equal(reactivateRes.status, 200);
  const oldTokenAfterReactivate = await api('/api/auth/me', { token: pwChangeRes.data.token });
  assert.equal(oldTokenAfterReactivate.status, 401);

  // Suspending a hotel blocks its manager's workspace endpoints until reactivated
  const mgrHorizonToken = await loginAs('manager.horizon@stayease.com');
  const suspendHotel = await api('/api/admin/hotels/2/status', {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'suspended' },
  });
  assert.equal(suspendHotel.status, 200);
  const mgrWhileSuspended = await api('/api/manager/dashboard', { token: mgrHorizonToken });
  assert.equal(mgrWhileSuspended.status, 403);

  await api('/api/admin/hotels/2/status', {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'active' },
  });
  const mgrAfterRestore = await api('/api/manager/dashboard', { token: mgrHorizonToken });
  assert.equal(mgrAfterRestore.status, 200);
});

test('prevents LIKE wildcard injection, type coercion, unsafe image URLs, compliance tampering, and dead AI routes', async () => {
  const adminToken = await loginAs('admin@stayease.com');
  const mgrToken = await loginAs('manager.azure@stayease.com');

  // Escaped LIKE wildcards do not dump all hotels or users
  const wildcardHotels = await api<{ hotels: unknown[] }>('/api/hotels?city=%25');
  assert.equal(wildcardHotels.status, 200);
  assert.equal(wildcardHotels.data.hotels.length, 0);

  const sqliUsers = await api<{ users: unknown[] }>(`/api/admin/users?q=${encodeURIComponent("' OR '1'='1")}`, {
    token: adminToken,
  });
  assert.equal(sqliUsers.status, 200);
  assert.equal(sqliUsers.data.users.length, 0);

  // Non-string body coercion rejected cleanly
  const objectEmailLogin = await api<{ error: string }>('/api/auth/login', {
    method: 'POST',
    body: { email: { toString: 'admin@stayease.com' }, password: 'StayEase@123' },
  });
  assert.equal(objectEmailLogin.status, 400);

  // Unsafe image URL schemes rejected
  const badHotelImg = await api('/api/admin/hotels', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Unsafe Script Hotel',
      city: 'Goa',
      address: '10 Beach Road, Goa',
      star_rating: 4,
      phone: '+91-832-5559999',
      email: 'unsafe@hotel.test',
      image_url: 'javascript:alert(1)',
    },
  });
  assert.equal(badHotelImg.status, 400);

  const badRtImg = await api('/api/manager/room-types', {
    method: 'POST',
    token: mgrToken,
    body: {
      name: 'XSS Suite',
      description: 'Test room',
      base_price: 5000,
      capacity: 2,
      image_url: 'data:text/html,<script>alert(1)</script>',
    },
  });
  assert.equal(badRtImg.status, 400);

  // Compliance checklist_total tampering rejected
  const adminComp = await api<{ records: { id: number }[] }>('/api/admin/compliance', { token: adminToken });
  assert.equal(adminComp.status, 200);
  const tamperRes = await api<{ error: string }>(`/api/admin/compliance/${adminComp.data.records[0].id}`, {
    method: 'PUT',
    token: adminToken,
    body: {
      status: 'compliant',
      checklist_completed: 1,
      checklist_total: 1,
      evidence_reference: 'Tampered checklist attempt',
      pending_documentation: 'None',
      recommendations: 'None',
      last_review_date: '2026-12-07',
    },
  });
  assert.equal(tamperRes.status, 400);
  assert.match(tamperRes.data.error, /cannot be modified/i);

  // Removed AI concierge routes return 404 JSON
  const deadChat = await api<{ error: string }>('/api/ai/chat', {
    method: 'POST',
    body: { messages: [{ role: 'user', text: 'Hi' }] },
  });
  assert.equal(deadChat.status, 404);
});

test('rate limiting enforces 429 Too Many Requests with Retry-After header when active', async () => {
  const prev = process.env.STAYEASE_DISABLE_RATE_LIMIT;
  process.env.STAYEASE_DISABLE_RATE_LIMIT = '0';
  try {
    let hit429 = false;
    let retryAfter: string | null = null;
    for (let i = 0; i < 20; i++) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'ratelimit.probe@example.com', password: 'WrongPassword@1' }),
      });
      if (res.status === 429) {
        hit429 = true;
        retryAfter = res.headers.get('retry-after');
        break;
      }
    }
    assert.equal(hit429, true);
    assert.ok(retryAfter && Number(retryAfter) >= 1);
  } finally {
    process.env.STAYEASE_DISABLE_RATE_LIMIT = prev;
  }
});



