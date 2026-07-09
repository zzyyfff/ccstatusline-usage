import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';

import { removeMetadataKeys } from './shared/metadata';

const MEDIUM_THRESHOLD = 178;

type ModelNameFormat = 'auto' | 'full' | 'short';

// Parse model ID into compact form: claude-opus-4-7 -> o4.7, claude-fable-5 -> f5
function compactModelName(name: string): string {
    // Strip claude- prefix and [1m] suffix (caller re-appends the suffix)
    const stripped = name.replace(/^claude-/, '').replace(/\[1m\]/gi, '');
    // Minimal override for vendor-prefixed model ids that the claude-style regex misses.
    // Handle both the base id and the "-thinking" variant reported by Claude Code.
    if (stripped === 'kimi-k2.7' || stripped === 'kimi-k2.7-thinking')
        return 'k2.7';
    // Match: {model-name}-{major}[-minor][-optional-date-suffix]
    const match = /^([a-z]+)-(\d+)(?:-(\d+))?/.exec(stripped);
    if (match) {
        const letter = match[1]?.charAt(0) ?? '';
        return match[3] ? `${letter}${match[2]}.${match[3]}` : `${letter}${match[2]}`;
    }
    return stripped;
}

// Name format controls how the model name is displayed. 'auto' is the historical behavior:
// full name, collapsing to the abbreviation only when the status line is narrower than
// MEDIUM_THRESHOLD. 'full' and 'short' pin it regardless of width so the user can choose.
function getModelNameFormat(item: WidgetItem): ModelNameFormat {
    const format = item.metadata?.nameFormat;
    return format === 'full' || format === 'short' ? format : 'auto';
}

function cycleModelNameFormat(item: WidgetItem): WidgetItem {
    const order: ModelNameFormat[] = ['auto', 'full', 'short'];
    const next = order[(order.indexOf(getModelNameFormat(item)) + 1) % order.length] ?? 'auto';
    if (next === 'auto')
        return removeMetadataKeys(item, ['nameFormat']);

    return {
        ...item,
        metadata: {
            ...item.metadata,
            nameFormat: next
        }
    };
}

export class ModelWidget implements Widget {
    getDefaultColor(): string { return 'ansi256:124'; }
    getDescription(): string { return 'Displays the Claude model name (e.g., Claude 3.5 Sonnet)'; }
    getDisplayName(): string { return 'Model'; }
    getCategory(): string { return 'Core'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const format = getModelNameFormat(item);
        return {
            displayText: this.getDisplayName(),
            modifierText: format === 'auto' ? undefined : format
        };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = getModelNameFormat(item);

        if (context.isPreview) {
            if (format === 'short')
                return item.rawValue ? 'o4.7' : 'M: o4.7';
            return item.rawValue ? 'Claude' : 'Model: Claude';
        }

        const model = context.data?.model;
        const modelId = typeof model === 'string' ? model : model?.id;
        const modelDisplayName = typeof model === 'string'
            ? model
            : (model?.display_name ?? model?.id);

        if (!modelDisplayName)
            return null;

        const is1m = modelId?.includes('[1m]') ?? false;
        const suffix = is1m ? '[1m]' : '';

        const width = context.terminalWidth ?? 0;
        const autoShort = width > 0 && width < MEDIUM_THRESHOLD;
        const useShort = format === 'short' || (format === 'auto' && autoShort);

        if (useShort && modelId) {
            const shortName = `${compactModelName(modelId)}${suffix}`;
            return item.rawValue ? shortName : `M: ${shortName}`;
        }

        // Strip context size indicators and any trailing parenthetical (e.g. "(1M context)")
        const cleanDisplayName = modelDisplayName
            .replace(/\[1m\]/gi, '')
            .replace(/\s*\(.*\)$/, '')
            .trim();

        const display = suffix ? `${cleanDisplayName}${suffix}` : cleanDisplayName;
        return item.rawValue ? display : `Model: ${display}`;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 'p', label: '(p) name format', action: 'cycle-name-format' }];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'cycle-name-format')
            return cycleModelNameFormat(item);

        return null;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
