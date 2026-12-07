import type { Express, Response } from 'express';
import { ISO_CERTIFICATION_DISCLAIMER, ISO_STANDARDS, ISO_STANDARD_CODES } from '../src/shared/isoStandards';
import { parsePositiveInt, summarizeComplianceRecords, validateComplianceTransition } from '../src/shared/rules';
import type { ComplianceStatus, IsoComplianceRecord, IsoStandardCode, PolicyDocStatus } from '../src/shared/types';
import { requireRole, type AuthenticatedRequest } from './auth';
import { ensureHotelComplianceRows, getDb } from './db';

const VALID_STANDARD_SET = new Set<string>(ISO_STANDARD_CODES);
const VALID_DOC_STATUSES = new Set<string>(['verified', 'in_progress', 'pending_review']);

function asTrimmedString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function mapComplianceRow(r: Record<string, unknown>): IsoComplianceRecord {
  return {
    id: Number(r.id),
    hotel_id: r.hotel_id === null || r.hotel_id === undefined ? null : Number(r.hotel_id),
    hotel_name: r.hotel_name ? String(r.hotel_name) : null,
    hotel_city: r.hotel_city ? String(r.hotel_city) : null,
    standard_code: String(r.standard_code) as IsoStandardCode,
    status: String(r.status) as ComplianceStatus,
    checklist_completed: Number(r.checklist_completed),
    checklist_total: Number(r.checklist_total),
    evidence_reference: String(r.evidence_reference || ''),
    pending_documentation: String(r.pending_documentation || ''),
    recommendations: String(r.recommendations || ''),
    last_review_date: r.last_review_date ? String(r.last_review_date) : null,
    reviewed_by: r.reviewed_by ? String(r.reviewed_by) : null,
    updated_at: String(r.updated_at || ''),
  };
}

export function registerComplianceRoutes(app: Express): void {
  // Public overview endpoint (safe summary, no sensitive PII or fake certificates)
  app.get('/api/public/compliance', (_req, res: Response) => {
    const db = getDb();
    const rawRecords = db
      .prepare(
        `SELECT r.*, NULL AS hotel_name, NULL AS hotel_city
           FROM iso_compliance_records r
          WHERE r.hotel_id IS NULL
          ORDER BY CASE r.standard_code
            WHEN 'ISO 9001' THEN 1
            WHEN 'ISO 14001' THEN 2
            WHEN 'ISO/IEC 27001' THEN 3
            WHEN 'ISO 45001' THEN 4
            ELSE 5 END`
      )
      .all() as Record<string, unknown>[];

    const records = rawRecords.map(mapComplianceRow);
    const summary = summarizeComplianceRecords(records);

    const docs = db
      .prepare(
        `SELECT id, standard_code, title, owner_role, doc_status, summary, last_updated, updated_by
           FROM iso_policy_documents
          ORDER BY id ASC`
      )
      .all();

    res.json({
      standards: ISO_STANDARDS,
      records,
      summary,
      policies: docs,
      disclaimer: ISO_CERTIFICATION_DISCLAIMER,
    });
  });

  // ===========================================================================
  // ADMIN COMPLIANCE GOVERNANCE
  // ===========================================================================
  app.get('/api/admin/compliance', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const hotelFilterRaw = req.query.hotel_id;
    let hotelFilterClause = '';
    const params: (string | number)[] = [];

    if (hotelFilterRaw === 'platform') {
      hotelFilterClause = 'WHERE r.hotel_id IS NULL';
    } else if (hotelFilterRaw !== undefined && hotelFilterRaw !== '' && hotelFilterRaw !== 'all') {
      const parsedHotelId = parsePositiveInt(hotelFilterRaw);
      if (!parsedHotelId) {
        res.status(400).json({ error: 'Invalid hotel filter ID.' });
        return;
      }
      ensureHotelComplianceRows(db, parsedHotelId);
      hotelFilterClause = 'WHERE r.hotel_id = ?';
      params.push(parsedHotelId);
    }

    const rawRecords = db
      .prepare(
        `SELECT r.*, h.name AS hotel_name, h.city AS hotel_city
           FROM iso_compliance_records r
           LEFT JOIN hotels h ON h.id = r.hotel_id
          ${hotelFilterClause}
          ORDER BY CASE WHEN r.hotel_id IS NULL THEN 0 ELSE 1 END, h.name ASC,
                   CASE r.standard_code
                     WHEN 'ISO 9001' THEN 1
                     WHEN 'ISO 14001' THEN 2
                     WHEN 'ISO/IEC 27001' THEN 3
                     WHEN 'ISO 45001' THEN 4
                     ELSE 5 END`
      )
      .all(...params) as Record<string, unknown>[];

    const records = rawRecords.map(mapComplianceRow);
    const platformRecords = records.filter((r) => r.hotel_id === null);
    const summary = summarizeComplianceRecords(platformRecords.length > 0 ? platformRecords : records);

    const hotels = db.prepare(`SELECT id, name, city, status FROM hotels ORDER BY name ASC`).all();
    const policies = db
      .prepare(
        `SELECT id, standard_code, title, owner_role, doc_status, summary, last_updated, updated_by
           FROM iso_policy_documents
          ORDER BY id DESC`
      )
      .all();

    res.json({
      standards: ISO_STANDARDS,
      records,
      summary,
      hotels,
      policies,
      disclaimer: ISO_CERTIFICATION_DISCLAIMER,
    });
  });

  app.put('/api/admin/compliance/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid compliance record ID.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare(`SELECT * FROM iso_compliance_records WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Compliance record not found.' });
      return;
    }

    if (
      req.body?.checklist_total !== undefined &&
      Number(req.body.checklist_total) !== Number(existing.checklist_total)
    ) {
      res.status(400).json({ error: 'Checklist total cannot be modified.' });
      return;
    }

    const status = asTrimmedString(req.body?.status) as ComplianceStatus;
    const checklistCompleted = Number(req.body?.checklist_completed);
    const checklistTotal = Number(existing.checklist_total);
    const evidenceReference = asTrimmedString(req.body?.evidence_reference);
    const pendingDocumentation = asTrimmedString(req.body?.pending_documentation);
    const recommendations = asTrimmedString(req.body?.recommendations);
    const lastReviewRaw = asTrimmedString(req.body?.last_review_date);
    const lastReviewDate = lastReviewRaw || null;
    const reviewedBy =
      req.body?.reviewed_by !== undefined ? asTrimmedString(req.body.reviewed_by) : req.currentUser!.full_name;

    if (
      evidenceReference.length > 300 ||
      pendingDocumentation.length > 300 ||
      recommendations.length > 500 ||
      reviewedBy.length > 100
    ) {
      res.status(400).json({ error: 'Documentation notes or recommendations exceed maximum length.' });
      return;
    }

    const errMsg = validateComplianceTransition({
      status,
      checklistCompleted,
      checklistTotal,
      evidenceReference,
      reviewedBy,
      lastReviewDate,
    });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    db.prepare(
      `UPDATE iso_compliance_records
          SET status = ?,
              checklist_completed = ?,
              checklist_total = ?,
              evidence_reference = ?,
              pending_documentation = ?,
              recommendations = ?,
              last_review_date = ?,
              reviewed_by = ?,
              updated_at = datetime('now')
        WHERE id = ?`
    ).run(
      status,
      checklistCompleted,
      checklistTotal,
      evidenceReference,
      pendingDocumentation,
      recommendations,
      lastReviewDate,
      reviewedBy || null,
      id
    );

    const updated = db
      .prepare(
        `SELECT r.*, h.name AS hotel_name, h.city AS hotel_city
           FROM iso_compliance_records r
           LEFT JOIN hotels h ON h.id = r.hotel_id
          WHERE r.id = ?`
      )
      .get(id) as Record<string, unknown>;

    res.json({ record: mapComplianceRow(updated), message: 'Compliance record updated.' });
  });

  app.post('/api/admin/compliance/policies', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const standardCode = asTrimmedString(req.body?.standard_code);
    const title = asTrimmedString(req.body?.title);
    const ownerRole = asTrimmedString(req.body?.owner_role);
    const docStatus = (asTrimmedString(req.body?.doc_status) || 'pending_review') as PolicyDocStatus;
    const summary = asTrimmedString(req.body?.summary);

    if (!VALID_STANDARD_SET.has(standardCode)) {
      res.status(400).json({ error: 'Select a valid ISO standard.' });
      return;
    }
    if (title.length < 4 || title.length > 160) {
      res.status(400).json({ error: 'Policy title must be between 4 and 160 characters.' });
      return;
    }
    if (ownerRole.length < 2 || ownerRole.length > 60) {
      res.status(400).json({ error: 'Owner role is required.' });
      return;
    }
    if (!VALID_DOC_STATUSES.has(docStatus)) {
      res.status(400).json({ error: 'Invalid policy documentation status.' });
      return;
    }
    if (summary.length < 8 || summary.length > 500) {
      res.status(400).json({ error: 'Policy summary must be between 8 and 500 characters.' });
      return;
    }

    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO iso_policy_documents (standard_code, title, owner_role, doc_status, summary, updated_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(standardCode, title, ownerRole, docStatus, summary, req.currentUser!.full_name);

    const policy = db.prepare(`SELECT * FROM iso_policy_documents WHERE id = ?`).get(info.lastInsertRowid);
    res.status(201).json({ policy, message: 'Compliance policy document saved.' });
  });

  app.patch('/api/admin/compliance/policies/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid policy ID.' });
      return;
    }

    const docStatus = asTrimmedString(req.body?.doc_status);
    if (!VALID_DOC_STATUSES.has(docStatus)) {
      res.status(400).json({ error: 'Invalid policy documentation status.' });
      return;
    }

    const db = getDb();
    const result = db
      .prepare(
        `UPDATE iso_policy_documents
            SET doc_status = ?, updated_by = ?, last_updated = datetime('now')
          WHERE id = ?`
      )
      .run(docStatus, req.currentUser!.full_name, id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Policy document not found.' });
      return;
    }

    res.json({ message: 'Policy status updated.' });
  });

  app.delete('/api/admin/compliance/policies/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid policy ID.' });
      return;
    }

    const result = getDb().prepare(`DELETE FROM iso_policy_documents WHERE id = ?`).run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Policy document not found.' });
      return;
    }

    res.json({ message: 'Policy document deleted.' });
  });

  // ===========================================================================
  // HOTEL MANAGER COMPLIANCE CHECKLISTS & GUIDELINES
  // ===========================================================================
  app.get('/api/manager/compliance', requireRole('manager'), (req: AuthenticatedRequest, res: Response) => {
    const hotelId = req.currentUser!.hotel_id!;
    const db = getDb();
    ensureHotelComplianceRows(db, hotelId);

    const rawRecords = db
      .prepare(
        `SELECT r.*, h.name AS hotel_name, h.city AS hotel_city
           FROM iso_compliance_records r
           JOIN hotels h ON h.id = r.hotel_id
          WHERE r.hotel_id = ?
          ORDER BY CASE r.standard_code
            WHEN 'ISO 9001' THEN 1
            WHEN 'ISO 14001' THEN 2
            WHEN 'ISO/IEC 27001' THEN 3
            WHEN 'ISO 45001' THEN 4
            ELSE 5 END`
      )
      .all(hotelId) as Record<string, unknown>[];

    const records = rawRecords.map(mapComplianceRow);
    const summary = summarizeComplianceRecords(records);

    res.json({
      standards: ISO_STANDARDS,
      records,
      summary,
      disclaimer: ISO_CERTIFICATION_DISCLAIMER,
    });
  });

  app.put('/api/manager/compliance/:id', requireRole('manager'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid compliance record ID.' });
      return;
    }

    const hotelId = req.currentUser!.hotel_id!;
    const db = getDb();
    const existing = db
      .prepare(`SELECT * FROM iso_compliance_records WHERE id = ? AND hotel_id = ?`)
      .get(id, hotelId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Property compliance record not found.' });
      return;
    }

    const status = (asTrimmedString(req.body?.status) || String(existing.status)) as ComplianceStatus;
    const checklistCompleted = Number(req.body?.checklist_completed);
    const checklistTotal = Number(existing.checklist_total);
    const evidenceReference = asTrimmedString(req.body?.evidence_reference);
    const pendingDocumentation = asTrimmedString(req.body?.pending_documentation);
    const recommendations = asTrimmedString(req.body?.recommendations);
    const lastReviewRaw = asTrimmedString(req.body?.last_review_date);
    const lastReviewDate = lastReviewRaw || null;
    const reviewedBy =
      req.body?.reviewed_by !== undefined ? asTrimmedString(req.body.reviewed_by) : req.currentUser!.full_name;

    if (
      evidenceReference.length > 300 ||
      pendingDocumentation.length > 300 ||
      recommendations.length > 500 ||
      reviewedBy.length > 100
    ) {
      res.status(400).json({ error: 'Checklist notes exceed allowed length.' });
      return;
    }

    const errMsg = validateComplianceTransition({
      status,
      checklistCompleted,
      checklistTotal,
      evidenceReference,
      reviewedBy,
      lastReviewDate,
    });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    db.prepare(
      `UPDATE iso_compliance_records
          SET status = ?,
              checklist_completed = ?,
              evidence_reference = ?,
              pending_documentation = ?,
              recommendations = ?,
              last_review_date = ?,
              reviewed_by = ?,
              updated_at = datetime('now')
        WHERE id = ? AND hotel_id = ?`
    ).run(
      status,
      checklistCompleted,
      evidenceReference,
      pendingDocumentation,
      recommendations,
      lastReviewDate,
      reviewedBy || null,
      id,
      hotelId
    );

    const updated = db
      .prepare(
        `SELECT r.*, h.name AS hotel_name, h.city AS hotel_city
           FROM iso_compliance_records r
           JOIN hotels h ON h.id = r.hotel_id
          WHERE r.id = ?`
      )
      .get(id) as Record<string, unknown>;

    res.json({ record: mapComplianceRow(updated), message: 'Hotel compliance checklist updated.' });
  });

  // ===========================================================================
  // GUEST & HOUSEKEEPING ROLE-SCOPED COMPLIANCE VIEWS
  // ===========================================================================
  app.get('/api/guest/compliance', requireRole('guest'), (_req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const rawRecords = db
      .prepare(
        `SELECT r.*, NULL AS hotel_name, NULL AS hotel_city
           FROM iso_compliance_records r
          WHERE r.hotel_id IS NULL
          ORDER BY CASE r.standard_code
            WHEN 'ISO 9001' THEN 1
            WHEN 'ISO 14001' THEN 2
            WHEN 'ISO/IEC 27001' THEN 3
            WHEN 'ISO 45001' THEN 4
            ELSE 5 END`
      )
      .all() as Record<string, unknown>[];

    const records = rawRecords.map(mapComplianceRow);
    res.json({
      standards: ISO_STANDARDS,
      records,
      summary: summarizeComplianceRecords(records),
      disclaimer: ISO_CERTIFICATION_DISCLAIMER,
    });
  });

  app.get('/api/housekeeping/compliance', requireRole('housekeeping'), (req: AuthenticatedRequest, res: Response) => {
    const hotelId = req.currentUser!.hotel_id!;
    const db = getDb();
    ensureHotelComplianceRows(db, hotelId);

    const rawRecords = db
      .prepare(
        `SELECT r.*, h.name AS hotel_name, h.city AS hotel_city
           FROM iso_compliance_records r
           JOIN hotels h ON h.id = r.hotel_id
          WHERE r.hotel_id = ?
            AND r.standard_code IN ('ISO 9001', 'ISO 14001', 'ISO 45001', 'ISO 22000')
          ORDER BY CASE r.standard_code
            WHEN 'ISO 9001' THEN 1
            WHEN 'ISO 14001' THEN 2
            WHEN 'ISO 45001' THEN 3
            ELSE 4 END`
      )
      .all(hotelId) as Record<string, unknown>[];

    const records = rawRecords.map(mapComplianceRow);
    const hkStandards = ISO_STANDARDS.filter((s) => s.code !== 'ISO/IEC 27001');

    res.json({
      standards: hkStandards,
      records,
      summary: summarizeComplianceRecords(records),
      disclaimer: ISO_CERTIFICATION_DISCLAIMER,
    });
  });
}
