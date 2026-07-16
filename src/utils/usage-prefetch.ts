import type { StatusJSON } from '../types/StatusJSON';
import type { WidgetItem } from '../types/Widget';

import type { UsageData } from './usage';
import { resolveProvider } from './usage/resolver';

type UsageDataField = Exclude<keyof UsageData, 'error'>;

const USAGE_WIDGET_TYPES = new Set<string>([
    'session-usage',
    'weekly-usage',
    'weekly-sonnet-usage',
    'weekly-opus-usage',
    'weekly-fable-usage',
    'block-timer',
    'reset-timer',
    'weekly-reset-timer',
    'weekly-pace',
    'extra-usage-utilization',
    'extra-usage-remaining'
]);

const USAGE_DATA_FIELDS: UsageDataField[] = [
    'sessionUsage',
    'sessionResetAt',
    'weeklyUsage',
    'weeklyResetAt',
    'weeklySonnetUsage',
    'weeklySonnetResetAt',
    'weeklyOpusUsage',
    'weeklyOpusResetAt',
    'weeklyFableUsage',
    'extraUsageEnabled',
    'extraUsageLimit',
    'extraUsageUsed',
    'extraUsageUtilization'
];

interface UsageFieldRequirement {
    alternatives?: UsageDataField[];
    field: UsageDataField;
}

const EMPTY_USAGE_REQUIREMENTS: UsageFieldRequirement[] = [];

const USAGE_WIDGET_REQUIREMENTS: Record<string, UsageFieldRequirement[]> = {
    'session-usage': [{ field: 'sessionUsage' }],
    'weekly-usage': [{ field: 'weeklyUsage' }],
    'weekly-sonnet-usage': [{ field: 'weeklySonnetUsage' }],
    'weekly-opus-usage': [{ field: 'weeklyOpusUsage' }],
    'weekly-fable-usage': [{ field: 'weeklyFableUsage' }],
    'block-timer': [{ field: 'sessionResetAt' }],
    'reset-timer': [{ field: 'sessionResetAt' }],
    'weekly-reset-timer': [{ field: 'weeklyResetAt' }],
    'weekly-pace': [{ field: 'weeklyUsage' }, { field: 'weeklyResetAt' }],
    'extra-usage-utilization': [
        { field: 'extraUsageEnabled' },
        { field: 'extraUsageUtilization' }
    ],
    'extra-usage-remaining': [
        { field: 'extraUsageEnabled' },
        { field: 'extraUsageLimit' },
        { field: 'extraUsageUsed' }
    ]
};

const USAGE_CURSOR_REQUIREMENTS: Record<string, UsageFieldRequirement> = {
    'session-usage': { field: 'sessionResetAt' },
    'weekly-usage': { field: 'weeklyResetAt' },
    'weekly-sonnet-usage': { field: 'weeklySonnetResetAt', alternatives: ['weeklyResetAt'] },
    'weekly-opus-usage': { field: 'weeklyOpusResetAt', alternatives: ['weeklyResetAt'] }
};

export function hasUsageDependentWidgets(lines: WidgetItem[][]): boolean {
    return lines.some(line => line.some(item => USAGE_WIDGET_TYPES.has(item.type)));
}

function isUsageCursorEnabled(item: WidgetItem): boolean {
    return item.metadata?.cursor === 'true';
}

function getUsageFieldRequirements(lines: WidgetItem[][]): UsageFieldRequirement[] {
    const requirements: UsageFieldRequirement[] = [];

    for (const line of lines) {
        for (const item of line) {
            requirements.push(...(USAGE_WIDGET_REQUIREMENTS[item.type] ?? EMPTY_USAGE_REQUIREMENTS));

            const cursorRequirement = USAGE_CURSOR_REQUIREMENTS[item.type];
            if (cursorRequirement && isUsageCursorEnabled(item)) {
                requirements.push(cursorRequirement);
            }
        }
    }

    return requirements;
}

function hasUsageDataField(data: UsageData | null | undefined, field: UsageDataField): boolean {
    return data?.[field] !== undefined;
}

function isUsageRequirementSatisfied(data: UsageData | null, requirement: UsageFieldRequirement): boolean {
    if (hasUsageDataField(data, requirement.field)) {
        return true;
    }

    return requirement.alternatives?.some(field => hasUsageDataField(data, field)) ?? false;
}

function getMissingFetchFields(data: UsageData | null, requirements: UsageFieldRequirement[]): UsageDataField[] {
    const missing = new Set<UsageDataField>();

    for (const requirement of requirements) {
        if (!isUsageRequirementSatisfied(data, requirement)) {
            missing.add(requirement.field);
        }
    }

    return Array.from(missing);
}

function hasAnyUsageDataField(data: UsageData | null | undefined): boolean {
    return USAGE_DATA_FIELDS.some(field => data?.[field] !== undefined);
}

function pickDefinedUsageFields(data: UsageData | null | undefined): Partial<UsageData> {
    return {
        ...(data?.sessionUsage !== undefined ? { sessionUsage: data.sessionUsage } : {}),
        ...(data?.sessionResetAt !== undefined ? { sessionResetAt: data.sessionResetAt } : {}),
        ...(data?.weeklyUsage !== undefined ? { weeklyUsage: data.weeklyUsage } : {}),
        ...(data?.weeklyResetAt !== undefined ? { weeklyResetAt: data.weeklyResetAt } : {}),
        ...(data?.weeklySonnetUsage !== undefined ? { weeklySonnetUsage: data.weeklySonnetUsage } : {}),
        ...(data?.weeklySonnetResetAt !== undefined ? { weeklySonnetResetAt: data.weeklySonnetResetAt } : {}),
        ...(data?.weeklyOpusUsage !== undefined ? { weeklyOpusUsage: data.weeklyOpusUsage } : {}),
        ...(data?.weeklyOpusResetAt !== undefined ? { weeklyOpusResetAt: data.weeklyOpusResetAt } : {}),
        ...(data?.weeklyFableUsage !== undefined ? { weeklyFableUsage: data.weeklyFableUsage } : {}),
        ...(data?.extraUsageEnabled !== undefined ? { extraUsageEnabled: data.extraUsageEnabled } : {}),
        ...(data?.extraUsageLimit !== undefined ? { extraUsageLimit: data.extraUsageLimit } : {}),
        ...(data?.extraUsageUsed !== undefined ? { extraUsageUsed: data.extraUsageUsed } : {}),
        ...(data?.extraUsageUtilization !== undefined ? { extraUsageUtilization: data.extraUsageUtilization } : {})
    };
}

function parseResetAtMs(resetAt: string | undefined): number | null {
    if (!resetAt) {
        return null;
    }

    const ms = Date.parse(resetAt);
    return Number.isNaN(ms) ? null : ms;
}

// When both sources carry resets_at for the same window and they disagree, the later
// resets_at identifies the source that has already seen a window rollover (or a
// server-side limit reset) — that source wins the window outright, regardless of the
// base precedence between payload and API data.
function newerWindowSource(payloadResetAt: string | undefined, apiResetAt: string | undefined): 'payload' | 'api' | null {
    const payloadMs = parseResetAtMs(payloadResetAt);
    const apiMs = parseResetAtMs(apiResetAt);
    if (payloadMs === null || apiMs === null || payloadMs === apiMs) {
        return null;
    }

    return payloadMs > apiMs ? 'payload' : 'api';
}

function applyWindowRecency(merged: UsageData, payload: UsageData, api: UsageData): void {
    // Each override applies only when the newer source also carries the usage value:
    // mixing the loser's percentage with the winner's resets_at would pair old-window
    // utilization with a new-window timer. When the newer source is reset-only, keep the
    // base result (a consistent pair from one source) and let the next fetch catch up.
    const session = newerWindowSource(payload.sessionResetAt, api.sessionResetAt);
    if (session) {
        const source = session === 'payload' ? payload : api;
        if (source.sessionUsage !== undefined) {
            merged.sessionResetAt = source.sessionResetAt;
            merged.sessionUsage = source.sessionUsage;
        }
    }

    const weekly = newerWindowSource(payload.weeklyResetAt, api.weeklyResetAt);
    if (weekly) {
        const source = weekly === 'payload' ? payload : api;
        if (source.weeklyUsage !== undefined) {
            merged.weeklyResetAt = source.weeklyResetAt;
            merged.weeklyUsage = source.weeklyUsage;
        }
    }

    const sonnet = newerWindowSource(payload.weeklySonnetResetAt, api.weeklySonnetResetAt);
    if (sonnet) {
        const source = sonnet === 'payload' ? payload : api;
        if (source.weeklySonnetUsage !== undefined) {
            merged.weeklySonnetResetAt = source.weeklySonnetResetAt;
            merged.weeklySonnetUsage = source.weeklySonnetUsage;
        }
    }

    const opus = newerWindowSource(payload.weeklyOpusResetAt, api.weeklyOpusResetAt);
    if (opus) {
        const source = opus === 'payload' ? payload : api;
        if (source.weeklyOpusUsage !== undefined) {
            merged.weeklyOpusResetAt = source.weeklyOpusResetAt;
            merged.weeklyOpusUsage = source.weeklyOpusUsage;
        }
    }
}

function mergeUsageData(rateLimitsData: UsageData | null, apiData: UsageData): UsageData {
    const payloadFields = pickDefinedUsageFields(rateLimitsData);
    const apiFields = pickDefinedUsageFields(apiData);

    // The statusline payload carries no timestamp and Claude Code re-sends the snapshot
    // from the session's last API response, so it can be arbitrarily stale. Fresh API
    // data (disk-cached for at most 180s) is authoritative and the payload only fills
    // gaps. Stale API data (served from the on-disk fallback after a failed fetch) has
    // the opposite relationship: the live payload wins where it has values.
    const merged: UsageData = apiData.stale
        ? { ...apiFields, ...payloadFields }
        : { ...payloadFields, ...apiFields };

    if (rateLimitsData) {
        applyWindowRecency(merged, rateLimitsData, apiData);
    }

    return {
        ...merged,
        ...(apiData.stale ? { stale: true } : {}),
        ...(apiData.error ? { error: apiData.error } : {})
    };
}

// Plausibility bounds for resets_at epoch values: 1e9 ≈ 2001, 1e10 ≈ 2286. A
// milliseconds-where-seconds-expected value (~1.7e12) would otherwise convert to a
// far-future timestamp that permanently wins the window-recency comparison.
const MIN_PLAUSIBLE_RESET_EPOCH_SECONDS = 1e9;
const MAX_PLAUSIBLE_RESET_EPOCH_SECONDS = 1e10;

function epochSecondsToIsoString(epochSeconds: number | null | undefined): string | undefined {
    if (epochSeconds === null || epochSeconds === undefined || !Number.isFinite(epochSeconds)) {
        return undefined;
    }
    if (epochSeconds < MIN_PLAUSIBLE_RESET_EPOCH_SECONDS || epochSeconds > MAX_PLAUSIBLE_RESET_EPOCH_SECONDS) {
        return undefined;
    }
    return new Date(epochSeconds * 1000).toISOString();
}

export function extractUsageDataFromRateLimits(rateLimits: StatusJSON['rate_limits']): UsageData | null {
    if (!rateLimits) {
        return null;
    }

    const sessionUsage = rateLimits.five_hour?.used_percentage ?? undefined;
    const sessionResetAt = epochSecondsToIsoString(rateLimits.five_hour?.resets_at);
    const weeklyUsage = rateLimits.seven_day?.used_percentage ?? undefined;
    const weeklyResetAt = epochSecondsToIsoString(rateLimits.seven_day?.resets_at);
    const weeklySonnetUsage = rateLimits.seven_day_sonnet === null ? 0 : rateLimits.seven_day_sonnet?.used_percentage ?? undefined;
    const weeklySonnetResetAt = epochSecondsToIsoString(rateLimits.seven_day_sonnet?.resets_at);
    const weeklyOpusUsage = rateLimits.seven_day_opus === null ? 0 : rateLimits.seven_day_opus?.used_percentage ?? undefined;
    const weeklyOpusResetAt = epochSecondsToIsoString(rateLimits.seven_day_opus?.resets_at);

    // Note: rate_limits does not include extra_usage data (extraUsageEnabled, etc.).
    // Those fields are only available via the API fetch path.
    const usageData: UsageData = {
        sessionUsage,
        sessionResetAt,
        weeklyUsage,
        weeklyResetAt,
        weeklySonnetUsage,
        weeklySonnetResetAt,
        weeklyOpusUsage,
        weeklyOpusResetAt
    };

    return hasAnyUsageDataField(usageData) ? usageData : null;
}

export async function prefetchUsageDataIfNeeded(lines: WidgetItem[][], data?: StatusJSON): Promise<UsageData | null> {
    if (!hasUsageDependentWidgets(lines)) {
        return null;
    }

    const model = data?.model;
    const modelId = (typeof model === 'string' ? model : model?.id) ?? '';
    const provider = resolveProvider(modelId);

    const rateLimitsData = extractUsageDataFromRateLimits(data?.rate_limits);
    const requirements = getUsageFieldRequirements(lines);
    const missingFields = getMissingFetchFields(rateLimitsData, requirements);

    // Always fetch, even when the payload satisfies every widget: the payload can be
    // arbitrarily stale, and the API (disk-cached, so at most one request per 180s) is
    // the only source that can catch that. requiredFields stays limited to the fields
    // the payload cannot provide, so a failed fetch only surfaces as an error for
    // widgets the payload cannot serve.
    const apiData = await provider.fetchUsage({ requiredFields: missingFields });
    const merged = mergeUsageData(rateLimitsData, apiData);

    // Drop the API error when the merged data already serves every widget — some widgets
    // (Reset Timer, Weekly Pace) render the error before checking their data fields, and
    // an OAuth error must not blank out widgets fully served by the payload.
    if (merged.error && requirements.every(requirement => isUsageRequirementSatisfied(merged, requirement))) {
        delete merged.error;
    }

    return merged;
}
