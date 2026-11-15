import defaultRulesJson from '../rules/bc-rtb.2026-2.json';

export interface RtbRules {
  id: string;
  version: string;
  jurisdiction: string;
  authority: string;
  reviewedAt: string | null;
  upload: { maxBytesNonVideo: number; maxBytesVideo: number };
  evidence: {
    disallowWebLinks: boolean;
    webLinkExtensions: string[];
    requireDescription: boolean;
    requireSignificance: boolean;
    requireTimecodesFor: string[];
  };
  fileName: { pattern: string; seqPad: number; maxLength: number };
  package: { summaryForm: { id: string; title: string }; landlordGetsIdenticalCopy: boolean };
  links: Record<string, string>;
  /** Added in 2026.2: phone numbers to show in the app. */
  contacts?: Record<string, { name: string; phones: string[]; web: string }>;
  /** Added in 2026.2: how records may be served and when they are deemed received. */
  service?: ServiceRules;
}

export interface ServiceMethodRule {
  label: string;
  /** How a letter says it, after "by": "registered mail", "attaching it to your door". */
  phrase: string;
  deemedReceivedDays: number;
  /** Allowed for records in general (RTA s. 88). */
  general: boolean;
  /** Allowed for an application for dispute resolution (RTA s. 89(1)). */
  disputeApplication: boolean;
  needsAddressForService?: boolean;
}

export interface ServiceRules {
  methods: Record<string, ServiceMethodRule>;
  textMessageIsService: boolean;
  noticeOfProceedingServeWithinDays: number;
  expeditedServeWithinDays: number;
  evidenceReceivedDaysBeforeHearing: { applicant: number; respondent: number };
  emergencyRepairCallAttempts: number;
  depositReturnDays: number;
}

/** Throws with a readable message if a rules file is missing fields or has the wrong types. */
export function parseRules(input: unknown): RtbRules {
  const r = input as Partial<RtbRules>;
  const problems: string[] = [];
  const need = (cond: boolean, msg: string) => {
    if (!cond) problems.push(msg);
  };
  need(typeof r?.id === 'string', 'id must be a string');
  need(typeof r?.version === 'string', 'version must be a string');
  need(typeof r?.upload?.maxBytesNonVideo === 'number' && r.upload.maxBytesNonVideo > 0, 'upload.maxBytesNonVideo must be a positive number');
  need(typeof r?.upload?.maxBytesVideo === 'number' && r.upload.maxBytesVideo > 0, 'upload.maxBytesVideo must be a positive number');
  need(Array.isArray(r?.evidence?.webLinkExtensions), 'evidence.webLinkExtensions must be an array');
  need(Array.isArray(r?.evidence?.requireTimecodesFor), 'evidence.requireTimecodesFor must be an array');
  need(typeof r?.fileName?.pattern === 'string' && r.fileName.pattern.includes('{title}'), 'fileName.pattern must include {title}');
  need(typeof r?.fileName?.maxLength === 'number', 'fileName.maxLength must be a number');
  need(typeof r?.links === 'object' && r.links !== null, 'links must be an object');
  if (problems.length) throw new Error(`Invalid RTB rules file: ${problems.join('; ')}`);
  return r as RtbRules;
}

export const defaultRules: RtbRules = parseRules(defaultRulesJson);
