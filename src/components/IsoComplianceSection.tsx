import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileWarning,
  HeartPulse,
  Info,
  Leaf,
  ShieldCheck,
  Utensils,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  ISO_CERTIFICATION_DISCLAIMER,
  ISO_STANDARDS,
  getIsoStandardDefinition,
} from '../shared/isoStandards';
import type {
  ComplianceStatus,
  ComplianceSummary,
  IsoComplianceRecord,
  IsoPolicyDocument,
  IsoStandardCode,
  PolicyDocStatus,
} from '../shared/types';

export function IsoStandardIcon({
  code,
  className = 'w-5 h-5',
}: {
  code: IsoStandardCode;
  className?: string;
}) {
  switch (code) {
    case 'ISO 9001':
      return <Award className={className} aria-hidden="true" />;
    case 'ISO 14001':
      return <Leaf className={className} aria-hidden="true" />;
    case 'ISO/IEC 27001':
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 'ISO 45001':
      return <HeartPulse className={className} aria-hidden="true" />;
    case 'ISO 22000':
      return <Utensils className={className} aria-hidden="true" />;
  }
}

export function ComplianceStatusLabel({ status }: { status: ComplianceStatus }) {
  if (status === 'compliant') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Compliant
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        In Progress
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Pending Review
    </span>
  );
}

export function PolicyDocStatusLabel({ status }: { status: PolicyDocStatus }) {
  if (status === 'verified') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Verified
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        In Progress
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Pending Review
    </span>
  );
}

export function CertificationDisclaimerBanner({ disclaimer = ISO_CERTIFICATION_DISCLAIMER }: { disclaimer?: string }) {
  return (
    <aside
      aria-label="ISO Certification Disclaimer"
      className="bg-slate-50 border border-slate-300 rounded-xl p-5 flex items-start gap-3.5"
    >
      <Info className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <div className="text-xs font-bold text-slate-900">Important Certification Disclaimer</div>
        <p className="text-xs text-slate-700 mt-1 leading-relaxed">{disclaimer}</p>
      </div>
    </aside>
  );
}

export function ComplianceOverviewKpis({ summary }: { summary: ComplianceSummary }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="text-xs font-medium text-slate-500">Standards Tracked</div>
        <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">{summary.total}</div>
        <div className="text-xs text-slate-500 mt-1">
          {summary.compliant} Compliant · {summary.in_progress} In Progress
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="text-xs font-medium text-slate-500">Pending Review</div>
        <div className="text-2xl font-bold text-amber-700 font-mono-num mt-1">{summary.pending_review}</div>
        <div className="text-xs text-slate-500 mt-1">Awaiting verified evidence</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="text-xs font-medium text-slate-500">Pending Documentation</div>
        <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">{summary.pending_docs_count}</div>
        <div className="text-xs text-slate-500 mt-1">Open documentation items</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="text-xs font-medium text-slate-500">Last Review Date</div>
        <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">
          {summary.last_review_date || 'Pending'}
        </div>
        <div className="text-xs text-slate-500 mt-1">Verified internal audit log</div>
      </div>
    </div>
  );
}

interface PublicCompliancePayload {
  records: IsoComplianceRecord[];
  summary: ComplianceSummary;
  policies: IsoPolicyDocument[];
  disclaimer: string;
}

export function IsoComplianceLandingSection({ onOpenPage }: { onOpenPage: () => void }) {
  const [data, setData] = useState<PublicCompliancePayload | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<PublicCompliancePayload>('/api/public/compliance')
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        // Fallback gracefully to static catalog if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const recordsByCode = new Map<IsoStandardCode, IsoComplianceRecord>();
  for (const r of data?.records || []) {
    recordsByCode.set(r.standard_code, r);
  }

  return (
    <section id="iso-compliance" className="max-w-7xl mx-auto px-6 py-16 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-blue-700">International Hospitality Framework</p>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
            ISO STANDARDS & QUALITY COMPLIANCE
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            StayEase aligns hotel service delivery, environmental stewardship, guest data security, workplace safety, and dining hygiene with five internationally recognized ISO management frameworks.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenPage}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#14213D] hover:bg-[#1E2F54] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Compliance Dashboard <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {data?.summary && <ComplianceOverviewKpis summary={data.summary} />}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {ISO_STANDARDS.map((std, idx) => {
          const rec = recordsByCode.get(std.code);
          return (
            <article
              key={std.code}
              className={`border ${std.accentBorder} ${std.accentBg} rounded-2xl p-6 flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md ${
                idx === 4 ? 'md:col-span-2 lg:col-span-1' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className={`w-11 h-11 rounded-xl ${std.iconBg} flex items-center justify-center shrink-0`}>
                    <IsoStandardIcon code={std.code} className="w-5 h-5" />
                  </div>
                  {rec && <ComplianceStatusLabel status={rec.status} />}
                </div>

                <div className="text-xs font-medium text-slate-500 mt-4">
                  {std.code} · {std.domain}
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-1">{std.title}</h3>
                <p className="text-sm text-slate-700 mt-2.5 leading-relaxed">{std.focus}</p>
                <p className="text-xs text-slate-600 mt-3 pt-3 border-t border-slate-200/80 leading-relaxed">
                  <span className="font-semibold text-slate-800">Application:</span> {std.hospitalityApplication}
                </p>
              </div>

              {rec && (
                <div className="mt-4 pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-600">
                  <span className="font-mono-num">
                    Checklist: {rec.checklist_completed}/{rec.checklist_total}
                  </span>
                  <span className="font-mono-num">
                    Review: {rec.last_review_date || 'Scheduled'}
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <CertificationDisclaimerBanner disclaimer={data?.disclaimer} />
    </section>
  );
}

export function IsoCompliancePage({ onBackHome }: { onBackHome: () => void }) {
  const [data, setData] = useState<PublicCompliancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCode, setSelectedCode] = useState<'all' | IsoStandardCode>('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<PublicCompliancePayload>('/api/public/compliance')
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load compliance dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const recordsByCode = new Map<IsoStandardCode, IsoComplianceRecord>();
  for (const r of data?.records || []) {
    recordsByCode.set(r.standard_code, r);
  }

  const visibleStandards =
    selectedCode === 'all' ? ISO_STANDARDS : ISO_STANDARDS.filter((s) => s.code === selectedCode);

  return (
    <div className="max-w-7xl mx-auto px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          ← Back to Home
        </button>
        <div className="text-xs font-medium text-slate-500">
          Quality, Environmental, Information Security, Safety & Food Hygiene
        </div>
      </div>

      <div className="bg-[#14213D] text-white rounded-2xl p-8 sm:p-10 space-y-3">
        <p className="text-xs font-semibold text-amber-300 tracking-wide">
          Governance, Hygiene, Security & Sustainability
        </p>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
          ISO STANDARDS & QUALITY COMPLIANCE
        </h1>
        <p className="text-sm sm:text-base text-slate-200 max-w-3xl leading-relaxed">
          Transparent compliance tracking across StayEase operations. Statuses reflect verified internal checklists, documentation readiness, and review dates—never automated certification claims.
        </p>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="bg-white border border-slate-200 rounded-xl h-28 animate-pulse" />
          ))}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
      )}

      {data && (
        <>
          <ComplianceOverviewKpis summary={data.summary} />

          {/* Interactive Standard Filter */}
          <div className="flex flex-wrap items-center gap-2 p-1.5 bg-slate-100 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setSelectedCode('all')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCode === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Standards ({ISO_STANDARDS.length})
            </button>
            {ISO_STANDARDS.map((std) => (
              <button
                key={std.code}
                type="button"
                onClick={() => setSelectedCode(std.code)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCode === std.code
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {std.code}
              </button>
            ))}
          </div>

          {/* Standard Cards & Checklist Progress */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {visibleStandards.map((std) => {
              const rec = recordsByCode.get(std.code);
              const pct = rec && rec.checklist_total > 0 ? Math.round((rec.checklist_completed / rec.checklist_total) * 100) : 0;

              return (
                <article
                  key={std.code}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 hover:shadow-md transition-shadow"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                      <div className={`w-11 h-11 rounded-xl ${std.iconBg} flex items-center justify-center shrink-0`}>
                        <IsoStandardIcon code={std.code} className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs font-medium text-slate-500">
                          {std.code} · {std.domain}
                        </div>
                        <h2 className="text-lg font-bold text-slate-900 mt-0.5">{std.title}</h2>
                      </div>
                    </div>
                    {rec && <ComplianceStatusLabel status={rec.status} />}
                  </div>

                  <div className="space-y-2 text-sm text-slate-600">
                    <p>{std.focus}</p>
                    <p>
                      <span className="font-semibold text-slate-900">Hotel Application:</span>{' '}
                      {std.hospitalityApplication}
                    </p>
                  </div>

                  {rec && (
                    <div className="space-y-3 pt-3 border-t border-slate-200">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                          <ClipboardCheck className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          Checklist Progress
                        </span>
                        <span className="font-mono-num font-semibold text-slate-900">
                          {rec.checklist_completed} / {rec.checklist_total} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            rec.status === 'compliant'
                              ? 'bg-emerald-600'
                              : rec.status === 'in_progress'
                              ? 'bg-blue-600'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <ul className="space-y-1.5 pt-1">
                        {std.checklistItems.map((item, i) => (
                          <li key={item} className="text-xs text-slate-600 flex items-start gap-2">
                            <span
                              className={`font-mono-num font-semibold shrink-0 ${
                                i < rec.checklist_completed ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            >
                              {i < rec.checklist_completed ? '✓' : '○'}
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                        <div>
                          <span className="font-semibold text-slate-700 block">Pending Documentation</span>
                          <span className="text-slate-600">
                            {rec.pending_documentation && rec.pending_documentation.trim() !== ''
                              ? rec.pending_documentation
                              : 'None'}
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-700 block">Last Review Date</span>
                          <span className="text-slate-600 font-mono-num">
                            {rec.last_review_date || 'Not yet reviewed'}
                            {rec.reviewed_by ? ` · ${rec.reviewed_by}` : ''}
                          </span>
                        </div>
                      </div>

                      {rec.recommendations && (
                        <div className="bg-slate-50 rounded-lg p-3 text-xs text-slate-700">
                          <span className="font-semibold text-slate-900">Improvement Recommendation:</span>{' '}
                          {rec.recommendations}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Compliance Improvement & Policy Register Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">Policy & Documentation Register</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Platform-wide SOPs and operational policies supporting ISO-aligned practices.
                </p>
              </div>
              <span className="text-xs text-slate-500 font-mono-num">{data.policies.length} Documents</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3 font-semibold">Standard</th>
                    <th className="px-6 py-3 font-semibold">Policy / Document</th>
                    <th className="px-6 py-3 font-semibold">Owner Role</th>
                    <th className="px-6 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.policies.map((doc) => {
                    const stdDef = getIsoStandardDefinition(doc.standard_code);
                    return (
                      <tr key={doc.id} className="hover:bg-slate-50">
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <span className={`text-xs font-semibold ${stdDef.accentText}`}>{doc.standard_code}</span>
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="font-semibold text-slate-900">{doc.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">{doc.summary}</div>
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-600 whitespace-nowrap">{doc.owner_role}</td>
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <PolicyDocStatusLabel status={doc.doc_status} />
                        </td>
                      </tr>
                    );
                  })}
                  {data.policies.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-6 py-8 text-center text-sm text-slate-500">
                        <FileWarning className="w-5 h-5 mx-auto text-slate-400 mb-1" aria-hidden="true" />
                        No policy documents recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <CertificationDisclaimerBanner disclaimer={data.disclaimer} />
        </>
      )}
    </div>
  );
}
