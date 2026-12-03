/**
 * US-J9-08 — `<LLMConfigForm />` : formulaire LLM polymorphe UNIQUE (variantes
 * `full` / `compact`), 100 % piloté par `ModelDescriptor.supportedParameters`
 * (`control`, min/max/step, `options`, `disables`, `visibleWhen`) — AUCUN
 * `if provider === …` (grep vérifié en revue).
 *
 * Règle anti-god-component : module neuf dans `components/llm/` — aucune ligne
 * ajoutée dans `V2AgentNode` ni `App.tsx`.
 *
 * Style : matrice APP_DESIGN §7 « Formulaires LLM » — modale sobre (fond
 * `gray-900/50`, bordure `gray-700`, accent focus `#00BFFF`/cyan), contraste AA.
 */

import React, { useMemo, useState } from 'react';

import { useLocalization } from '../../hooks/useLocalization';
import type { LLMExecutionConfig, ModelDescriptor, ParameterDefinition } from '../../types/llm/modelDescriptor.types';
import { getDisabledParameters, getVisibleParameters } from '../../types/llm/modelDescriptor.types';

export type LLMConfigFormVariant = 'full' | 'compact';

export interface LLMConfigFormProps {
  /** Descripteur du modèle courant — pilote tout le rendu. Null = état prudent. */
  descriptor: ModelDescriptor | null;
  /** Config courante (résolue par `useResolvedLLMConfig`). */
  config: LLMExecutionConfig;
  /** Appelé à chaque changement de paramètre (config complète en retour). */
  onChange: (next: LLMExecutionConfig) => void;
  variant?: LLMConfigFormVariant;
  disabled?: boolean;
  className?: string;
}

const serializeOptionValue = (value: unknown): string => JSON.stringify(value);

const parseOptionValue = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
};

const formatValue = (value: unknown): string => {
  if (value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const ParameterField: React.FC<{
  param: ParameterDefinition;
  config: LLMExecutionConfig;
  disabled: boolean;
  compact: boolean;
  onChange: (next: LLMExecutionConfig) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}> = ({ param, config, disabled, compact, onChange, t }) => {
  const record = config as Record<string, unknown>;
  const current = record[param.name];
  const [jsonError, setJsonError] = useState<string | null>(null);

  const setValue = (value: unknown) => {
    const next = { ...config } as Record<string, unknown>;
    if (value === undefined) delete next[param.name];
    else next[param.name] = value;
    onChange(next as LLMExecutionConfig);
  };

  const label = (
    <label
      htmlFor={`llm-param-${param.name}`}
      className={`block font-medium text-gray-300 ${compact ? 'text-xs mb-1' : 'text-sm mb-2'}`}
      title={param.description}
    >
      {param.label}
    </label>
  );

  const inputClass = `w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white focus:border-cyan-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
    compact ? 'text-xs' : 'text-sm'
  }`;

  switch (param.control) {
    case 'slider': {
      const min = param.min ?? 0;
      const max = param.max ?? 1;
      const step = param.step ?? 0.1;
      const numeric = typeof current === 'number' ? current : ((param.defaultValue as number) ?? min);
      return (
        <div data-testid={`llm-param-${param.name}`}>
          {label}
          <div className="flex items-center gap-3">
            <input
              id={`llm-param-${param.name}`}
              type="range"
              min={min}
              max={max}
              step={step}
              value={numeric}
              disabled={disabled}
              onChange={(e) => setValue(Number(e.target.value))}
              className="flex-1 accent-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className={`text-gray-200 font-mono ${compact ? 'text-xs' : 'text-sm'}`} data-testid={`llm-param-${param.name}-value`}>
              {numeric}
            </span>
          </div>
        </div>
      );
    }
    case 'number': {
      return (
        <div data-testid={`llm-param-${param.name}`}>
          {label}
          <input
            id={`llm-param-${param.name}`}
            type="number"
            min={param.min}
            max={param.max}
            step={param.step ?? 1}
            value={typeof current === 'number' ? current : ''}
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value;
              setValue(raw === '' ? undefined : Number(raw));
            }}
            className={inputClass}
          />
        </div>
      );
    }
    case 'select': {
      return (
        <div data-testid={`llm-param-${param.name}`}>
          {label}
          <select
            id={`llm-param-${param.name}`}
            value={current === undefined ? '' : serializeOptionValue(current)}
            disabled={disabled}
            onChange={(e) => setValue(e.target.value === '' ? undefined : parseOptionValue(e.target.value))}
            className={inputClass}
          >
            {current === undefined && <option value="">{t('llmConfigForm_defaultOption')}</option>}
            {(param.options ?? []).map((opt) => (
              <option key={serializeOptionValue(opt.value)} value={serializeOptionValue(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    }
    case 'toggle': {
      const checked = current === true;
      return (
        <div data-testid={`llm-param-${param.name}`}>
          <label className={`flex items-center gap-2 ${compact ? 'text-xs' : 'text-sm'} text-gray-300`} title={param.description}>
            <input
              id={`llm-param-${param.name}`}
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={(e) => setValue(e.target.checked)}
              className="h-4 w-4 rounded border-gray-500 bg-gray-700 text-cyan-500 focus:ring-cyan-500 disabled:cursor-not-allowed disabled:opacity-50"
            />
            {param.label}
          </label>
        </div>
      );
    }
    case 'json_schema': {
      const text = current === undefined ? '' : JSON.stringify(current, null, 2);
      return (
        <div data-testid={`llm-param-${param.name}`}>
          {label}
          <textarea
            id={`llm-param-${param.name}`}
            rows={compact ? 4 : 6}
            value={text}
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw.trim() === '') {
                setJsonError(null);
                setValue(undefined);
                return;
              }
              try {
                const parsed: unknown = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                  setJsonError(t('llmConfigForm_jsonObjectRequired'));
                  return;
                }
                setJsonError(null);
                setValue(parsed);
              } catch {
                setJsonError(t('llmConfigForm_jsonInvalid'));
              }
            }}
            className={`${inputClass} font-mono`}
            spellCheck={false}
          />
          {jsonError && (
            <p className={`text-red-400 mt-1 ${compact ? 'text-xs' : 'text-xs'}`} role="alert">
              {jsonError}
            </p>
          )}
        </div>
      );
    }
    default: {
      return (
        <div data-testid={`llm-param-${param.name}`}>
          {label}
          <input
            id={`llm-param-${param.name}`}
            type="text"
            value={formatValue(current)}
            disabled={disabled}
            onChange={(e) => setValue(e.target.value)}
            className={inputClass}
          />
        </div>
      );
    }
  }
};

export const LLMConfigForm: React.FC<LLMConfigFormProps> = ({
  descriptor,
  config,
  onChange,
  variant = 'full',
  disabled = false,
  className = '',
}) => {
  const { t } = useLocalization();
  const compact = variant === 'compact';

  const visibleParams = useMemo(() => (descriptor ? getVisibleParameters(descriptor, config) : []), [descriptor, config]);
  const disabledParams = useMemo(() => (descriptor ? getDisabledParameters(descriptor, config) : []), [descriptor, config]);

  if (!descriptor) {
    return (
      <div
        data-testid="llm-config-form-empty"
        className={`bg-gray-900/50 rounded-lg border border-gray-700 text-gray-400 ${compact ? 'p-2 text-xs' : 'p-4 text-sm'} ${className}`}
      >
        {t('llmConfigForm_noDescriptor')}
      </div>
    );
  }

  return (
    <div
      data-testid="llm-config-form"
      data-variant={variant}
      className={`bg-gray-900/50 rounded-lg border border-gray-700 ${compact ? 'p-2' : 'p-4'} ${className}`}
    >
      <h3 className={`font-semibold text-white ${compact ? 'text-sm mb-2' : 'text-lg mb-4'}`}>
        {t('llmConfigForm_title', { model: descriptor.displayName || descriptor.id })}
      </h3>
      {visibleParams.length === 0 ? (
        <p className={`text-gray-400 ${compact ? 'text-xs' : 'text-sm'}`}>{t('llmConfigForm_noParameters')}</p>
      ) : (
        <div className={compact ? 'flex flex-col gap-2' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
          {visibleParams.map((param) => (
            <ParameterField
              key={param.name}
              param={param}
              config={config}
              disabled={disabled}
              compact={compact}
              onChange={onChange}
              t={t}
            />
          ))}
        </div>
      )}
      {disabledParams.length > 0 && (
        <p className={`text-amber-300/90 mt-3 ${compact ? 'text-xs' : 'text-xs'}`} data-testid="llm-config-form-disabled-hint">
          {t('llmConfigForm_disabledHint', { params: disabledParams.join(', ') })}
        </p>
      )}
    </div>
  );
};

export default LLMConfigForm;
