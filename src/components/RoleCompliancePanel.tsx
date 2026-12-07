import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ClipboardCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ISO_STANDARD_CODES, getIsoStandardDefinition, type IsoStandardDefinition } from '../shared/isoStandards';
import type {
  ComplianceStatus,
  ComplianceSummary,
  IsoComplianceRecord,
  IsoPolicyDocument,
  IsoStandardCode,
  PolicyDocStatus,
  UserRole,
} from '../shared/types';
import {
  CertificationDisclaimerBanner,
  ComplianceOverviewKpis,
  ComplianceStatusLabel,
  IsoStandardIcon,
  PolicyDocStatusLabel,
} from './IsoComplianceSection';
import { ConfirmDialog } from './Toast';

interface RoleComplianceResponse {
  standards: IsoStandardDefinition[];
  records: IsoComplianceRecord[];
  summary: ComplianceSummary;
  hotels?: { id: number; name: string; city: string; status: string }[];
  policies?: IsoPolicyDocument[];
  disclaimer: string;
}

export function RoleCompliancePanel({
  role,
  token,
  userName,
  notify,
}: {
  role: UserRole;
  token: string;
  userName: string;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [data, setData] = useState<RoleComplianceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hotelFilter, setHotelFilter] = useState('all');

  // Record edit state (Admin & Manager)
  const [editingRecord, setEditingRecord] = useState<IsoComplianceRecord | null>(null);
  const [editStatus, setEditStatus] = useState<ComplianceStatus>('in_progress');
  const [editCompleted, setEditCompleted] = useState('0');
  const [editEvidence, setEditEvidence] = useState('');
  const [editPendingDocs, setEditPendingDocs] = useState('');
  const [editRecs, setEditRecs] = useState('');
  const [editReviewDate, setEditReviewDate] = useState('');
  const [editReviewer, setEditReviewer] = useState(userName);
  const [savingRecord, setSavingRecord] = useState(false);

  // Admin policy document form
  const [showPolicyForm, setShowPolicyForm] = useState(false);
  const [policyStd, setPolicyStd] = useState<IsoStandardCode>('ISO 9001');
  const [policyTitle, setPolicyTitle] = useState('');
  const [policyOwner, setPolicyOwner] = useState('Hotel Manager');
  const [policyStatus, setPolicyStatus] = useState<PolicyDocStatus>('in_progress');
  const [policySummary, setPolicySummary] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [deletePolicyTarget, setDeletePolicyTarget] = useState<IsoPolicyDocument | null>(null);

  const loadCompliance = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint =
        role === 'admin'
          ? `/api/admin/compliance?hotel_id=${encodeURIComponent(hotelFilter)}`
          : role === 'manager'
          ? '/api/manager/compliance'
          : role === 'guest'
          ? '/api/guest/compliance'
          : '/api/housekeeping/compliance';

      const res = await apiRequest<RoleComplianceResponse>(endpoint, { token });
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load compliance records.');
    } finally {
      setLoading(false);
    }
  }, [hotelFilter, notify, role, token]);

  useEffect(() => {
    loadCompliance();
  }, [loadCompliance]);

  function openEditRecord(rec: IsoComplianceRecord) {
    setEditingRecord(rec);
    setEditStatus(rec.status);
    setEditCompleted(String(rec.checklist_completed));
    setEditEvidence(rec.evidence_reference);
    setEditPendingDocs(rec.pending_documentation);
    setEditRecs(rec.recommendations);
    setEditReviewDate(rec.last_review_date || new Date().toISOString().slice(0, 10));
    setEditReviewer(rec.reviewed_by || userName);
  }

  async function handleSaveRecord(e: FormEvent) {
    e.preventDefault();
    if (!editingRecord) return;
    setSavingRecord(true);
    try {
      const endpoint =
        role === 'admin'
          ? `/api/admin/compliance/${editingRecord.id}`
          : `/api/manager/compliance/${editingRecord.id}`;

      const res = await apiRequest<{ message: string }>(endpoint, {
        method: 'PUT',
        token,
        body: {
          status: editStatus,
          checklist_completed: Number(editCompleted),
          checklist_total: editingRecord.checklist_total,
          evidence_reference: editEvidence,
          pending_documentation: editPendingDocs,
          recommendations: editRecs,
          last_review_date: editReviewDate || null,
          reviewed_by: editReviewer,
        },
      });
      notify('success', res.message);
      setEditingRecord(null);
      loadCompliance();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update compliance record.');
    } finally {
      setSavingRecord(false);
    }
  }

  async function handleCreatePolicy(e: FormEvent) {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/compliance/policies', {
        method: 'POST',
        token,
        body: {
          standard_code: policyStd,
          title: policyTitle,
          owner_role: policyOwner,
          doc_status: policyStatus,
          summary: policySummary,
        },
      });
      notify('success', res.message);
      setPolicyTitle('');
      setPolicySummary('');
      setShowPolicyForm(false);
      loadCompliance();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create policy document.');
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleUpdatePolicyStatus(policyId: number, docStatus: PolicyDocStatus) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/compliance/policies/${policyId}`, {
        method: 'PATCH',
        token,
        body: { doc_status: docStatus },
      });
      notify('success', res.message);
      loadCompliance();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update policy status.');
    }
  }

  async function handleDeletePolicy() {
    if (!deletePolicyTarget) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/compliance/policies/${deletePolicyTarget.id}`, {
        method: 'DELETE',
        token,
      });
      notify('success', res.message);
      setDeletePolicyTarget(null);
      loadCompliance();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete policy.');
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="bg-white border border-slate-200 rounded-xl h-24 animate-pulse" />
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl h-64 animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        Compliance records are currently unavailable.
      </div>
    );
  }

  const roleHeading =
    role === 'admin'
      ? 'Platform ISO Governance & Policy Records'
      : role === 'manager'
      ? 'Property ISO Guidelines & Checklists'
      : role === 'guest'
      ? 'Guest Quality, Safety & Data Protection Commitments'
      : 'Housekeeping Hygiene, Eco & Workplace Safety Guidelines';

  const roleSubtitle =
    role === 'admin'
      ? 'Oversee ISO compliance readiness, verify evidence before marking standards compliant, and manage platform SOP documentation.'
      : role === 'manager'
      ? 'Review applicable standards for your property, update compliance checklists, and track pending documentation.'
      : role === 'guest'
      ? 'Understand how StayEase maintains quality hospitality operations, food hygiene, safety, and guest record security.'
      : 'Follow practical daily checklists for room hygiene, waste and energy conservation, chemical safety, and dining sanitation.';

  const canEdit = role === 'admin' || role === 'manager';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{roleHeading}</h2>
          <p className="text-xs text-slate-600 mt-1">{roleSubtitle}</p>
        </div>

        {role === 'admin' && data.hotels && (
          <div className="flex items-center gap-2">
            <label htmlFor="admin-iso-hotel-filter" className="text-xs font-semibold text-slate-600">
              Scope:
            </label>
            <select
              id="admin-iso-hotel-filter"
              value={hotelFilter}
              onChange={(e) => setHotelFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">All Scopes (Platform + Hotels)</option>
              <option value="platform">Platform Baseline Only</option>
              {data.hotels.map((h) => (
                <option key={h.id} value={String(h.id)}>
                  {h.name} ({h.city})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <ComplianceOverviewKpis summary={data.summary} />

      {/* Edit Modal / Inline Drawer for Admin & Manager */}
      {canEdit && editingRecord && (
        <form onSubmit={handleSaveRecord} className="bg-white border border-blue-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Update {editingRecord.standard_code} —{' '}
                {editingRecord.hotel_name ? `${editingRecord.hotel_name}` : 'Platform Baseline'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Verified evidence documentation, completed checklist items, reviewer name, and review date are required before marking a standard Compliant.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingRecord(null)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="iso-edit-status" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Compliance Status
              </label>
              <select
                id="iso-edit-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as ComplianceStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="pending_review">Pending Review</option>
                <option value="in_progress">In Progress</option>
                <option value="compliant">Compliant (Verified Evidence Required)</option>
              </select>
            </div>
            <div>
              <label htmlFor="iso-edit-checklist" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Checklist Completed (Max {editingRecord.checklist_total})
              </label>
              <input
                id="iso-edit-checklist"
                type="number"
                min={0}
                max={editingRecord.checklist_total}
                required
                value={editCompleted}
                onChange={(e) => setEditCompleted(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="iso-edit-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Last Review Date
              </label>
              <input
                id="iso-edit-date"
                type="date"
                value={editReviewDate}
                onChange={(e) => setEditReviewDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="iso-edit-reviewer" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Reviewed By
              </label>
              <input
                id="iso-edit-reviewer"
                type="text"
                value={editReviewer}
                onChange={(e) => setEditReviewer(e.target.value)}
                placeholder="Reviewer name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="iso-edit-evidence" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Verified Evidence / Internal Audit Reference
              </label>
              <input
                id="iso-edit-evidence"
                type="text"
                value={editEvidence}
                onChange={(e) => setEditEvidence(e.target.value)}
                placeholder="e.g. Internal SOP Log #2026-Q4 (no fake ISO certs)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="iso-edit-pending" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Pending Documentation
              </label>
              <input
                id="iso-edit-pending"
                type="text"
                value={editPendingDocs}
                onChange={(e) => setEditPendingDocs(e.target.value)}
                placeholder="e.g. Monthly waste disposal log or None"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="iso-edit-recs" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Compliance Improvement Recommendations
            </label>
            <textarea
              id="iso-edit-recs"
              rows={2}
              value={editRecs}
              onChange={(e) => setEditRecs(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={savingRecord}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {savingRecord ? 'Saving...' : 'Save Compliance Update'}
            </button>
          </div>
        </form>
      )}

      {/* Role Guidelines & Checklist Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {data.standards.map((std) => {
          const matching = data.records.filter((r) => r.standard_code === std.code);
          const primary = matching[0];
          const guidanceText =
            role === 'admin'
              ? std.roleGuidance.admin
              : role === 'manager'
              ? std.roleGuidance.manager
              : role === 'guest'
              ? std.roleGuidance.guest
              : std.roleGuidance.housekeeping;

          return (
            <article key={std.code} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-xl ${std.iconBg} flex items-center justify-center shrink-0`}>
                    <IsoStandardIcon code={std.code} className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      {std.code} · {std.domain}
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{std.shortTitle}</h3>
                  </div>
                </div>
                {primary && <ComplianceStatusLabel status={primary.status} />}
              </div>

              <p className="text-sm text-slate-700 leading-relaxed">{guidanceText}</p>

              {(role === 'manager' || role === 'housekeeping') && (
                <div className="bg-slate-50 rounded-lg p-3.5 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                    <ClipboardCheck className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Operational Checklist Focus
                  </div>
                  <ul className="space-y-1">
                    {std.checklistItems.map((item) => (
                      <li key={item} className="text-xs text-slate-600 flex items-start gap-2">
                        <span aria-hidden="true" className="text-slate-400">
                          •
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {primary && (
                <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                    <span className="font-mono-num">
                      Checklist: {primary.checklist_completed}/{primary.checklist_total}
                    </span>
                    <span className="font-mono-num">
                      Last Review: {primary.last_review_date || 'Pending'}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    <span className="font-semibold text-slate-800">Pending Docs:</span>{' '}
                    {primary.pending_documentation || 'None'}
                  </div>
                  {primary.recommendations && (
                    <div className="text-slate-600">
                      <span className="font-semibold text-slate-800">Recommendation:</span>{' '}
                      {primary.recommendations}
                    </div>
                  )}
                  {role === 'manager' && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => openEditRecord(primary)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded-lg cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Update Checklist & Docs
                      </button>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Admin Full Compliance Table + Policy & Documentation Management */}
      {role === 'admin' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">All Compliance Records ({data.records.length})</h3>
              <span className="text-xs text-slate-500">Click Edit to verify evidence or update status</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Scope</th>
                    <th className="px-4 py-3 font-semibold">Standard</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Checklist</th>
                    <th className="px-4 py-3 font-semibold">Pending Docs</th>
                    <th className="px-4 py-3 font-semibold">Last Review</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.records.map((rec) => {
                    const stdDef = getIsoStandardDefinition(rec.standard_code);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 text-xs font-medium text-slate-800">
                          {rec.hotel_name ? `${rec.hotel_name} (${rec.hotel_city})` : 'Platform Baseline'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`text-xs font-semibold ${stdDef.accentText}`}>{rec.standard_code}</span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <ComplianceStatusLabel status={rec.status} />
                        </td>
                        <td className="px-4 py-3 font-mono-num text-xs text-slate-700">
                          {rec.checklist_completed}/{rec.checklist_total}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                          {rec.pending_documentation || 'None'}
                        </td>
                        <td className="px-4 py-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {rec.last_review_date || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openEditRecord(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" /> Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Policy & Documentation Records</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Maintain platform SOPs, verification status, and compliance guides.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPolicyForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {showPolicyForm ? 'Close Form' : 'Add Policy Record'}
              </button>
            </div>

            {showPolicyForm && (
              <form onSubmit={handleCreatePolicy} className="p-6 bg-slate-50 border-b border-slate-200 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor="pol-std" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      ISO Standard
                    </label>
                    <select
                      id="pol-std"
                      value={policyStd}
                      onChange={(e) => setPolicyStd(e.target.value as IsoStandardCode)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {ISO_STANDARD_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="pol-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Policy / SOP Title
                    </label>
                    <input
                      id="pol-title"
                      type="text"
                      required
                      minLength={4}
                      value={policyTitle}
                      onChange={(e) => setPolicyTitle(e.target.value)}
                      placeholder="e.g. Restaurant Cold-Chain Verification SOP"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="pol-owner" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Owner Role
                    </label>
                    <input
                      id="pol-owner"
                      type="text"
                      required
                      value={policyOwner}
                      onChange={(e) => setPolicyOwner(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="pol-status" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Documentation Status
                    </label>
                    <select
                      id="pol-status"
                      value={policyStatus}
                      onChange={(e) => setPolicyStatus(e.target.value as PolicyDocStatus)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="pending_review">Pending Review</option>
                      <option value="in_progress">In Progress</option>
                      <option value="verified">Verified</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="pol-summary" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Summary
                    </label>
                    <input
                      id="pol-summary"
                      type="text"
                      required
                      minLength={8}
                      value={policySummary}
                      onChange={(e) => setPolicySummary(e.target.value)}
                      placeholder="Scope, frequency, and verification method"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingPolicy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                  >
                    {savingPolicy ? 'Saving...' : 'Save Policy Document'}
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Standard</th>
                    <th className="px-4 py-3 font-semibold">Title & Summary</th>
                    <th className="px-4 py-3 font-semibold">Owner</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(data.policies || []).map((doc) => (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {doc.standard_code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{doc.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{doc.summary}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{doc.owner_role}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <PolicyDocStatusLabel status={doc.doc_status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <select
                            aria-label={`Change status for ${doc.title}`}
                            value={doc.doc_status}
                            onChange={(e) => handleUpdatePolicyStatus(doc.id, e.target.value as PolicyDocStatus)}
                            className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            <option value="pending_review">Pending Review</option>
                            <option value="in_progress">In Progress</option>
                            <option value="verified">Verified</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Delete ${doc.title}`}
                            onClick={() => setDeletePolicyTarget(doc)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <CertificationDisclaimerBanner disclaimer={data.disclaimer} />

      <ConfirmDialog
        open={Boolean(deletePolicyTarget)}
        title="Delete Policy Document"
        message={
          deletePolicyTarget ? `Remove "${deletePolicyTarget.title}" from the compliance documentation register?` : ''
        }
        confirmLabel="Delete Policy"
        onConfirm={handleDeletePolicy}
        onCancel={() => setDeletePolicyTarget(null)}
      />
    </div>
  );
}
