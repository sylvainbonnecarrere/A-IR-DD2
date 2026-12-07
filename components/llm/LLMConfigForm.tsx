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
import { isFieldCustomized, llmParamField } from '../../utils/llm/prototypeSync';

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
  /** US-J9-09 : champs personnalisés sur l'instance (`llmExecutionConfig.<param>`). */
  customizedFields?: string[];
  /** US-J9-09 : appelé à la première modification d'un champ (detach-on-edit). */
  onFieldEdited?: (field: string) => void;
  /** US-J9-09 : « Réinitialiser selon le prototype » pour un champ. */
  onResetField?: (field: string) => void;
  /**
   * US-J9-16 : plafond de coût USD de l'instance d'agent (`configuration_json.maxCostUsd`),
   * rendu dans le bloc « Paramètres du modèle XXX » — enforcement hard côté proxy.
   */
  budgetCap?: {
    value?: number;
    onChange: (value: number | undefined) => void;
  };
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
  customizedFields?: string[];
  onFieldEdited?: (field: string) => void;
  onResetField?: (field: string) => void;
}> = ({ param, config, disabled, compact, onChange, t, customizedFields, onFieldEdited, onResetField }) => {
  const record = config as Record<string, unknown>;
  const current = record[param.name];
  const [jsonError, setJsonError] = useState<string | null>(null);

  const fieldId = llmParamField(param.name);
  const customized = isFieldCustomized(customizedFields, fieldId);

  const setValue = (value: unknown) => {
    const next = { ...config } as Record<string, unknown>;
    if (value === undefined) delete next[param.name];
    else next[param.name] = value;
    onChange(next as LLMExecutionConfig);
    onFieldEdited?.(fieldId);
  };

  // US-J9-09 : en-tête de champ avec badge « Personnalisé (Workflow) » + reset prototype
  // (le <label> historique est fusionné dans fieldHeader — ne pas réintroduire de variable inutilisée)
  const fieldHeader = (
    <div className={`flex items-center gap-2 ${compact ? 'mb-1' : 'mb-2'}`}>
      <label
        htmlFor={`llm-param-${param.name}`}
        className={`font-medium text-gray-300 ${compact ? 'text-xs' : 'text-sm'}`}
        title={param.description}
      >
        {param.label}
      </label>
      {customized && (
        <span
          data-testid={`llm-param-${param.name}-customized`}
          className="text-[10px] text-amber-300/90 border border-amber-500/40 rounded-full px-1.5 py-px"
        >
          {t('prototypeSync_customizedBadge')}
        </span>
      )}
      {customized && onResetField && (
        <button
          type="button"
          data-testid={`llm-param-${param.name}-reset`}
          onClick={() => onResetField(fieldId)}
          disabled={disabled}
          className="text-[10px] text-cyan-400 hover:text-cyan-300 underline disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('prototypeSync_resetButton')}
        </button>
      )}
    </div>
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
          {fieldHeader}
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
          {fieldHeader}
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
          {fieldHeader}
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
          <div className={`flex items-center gap-2 flex-wrap ${compact ? 'text-xs' : 'text-sm'}`}>
            <label className="flex items-center gap-2 text-gray-300" title={param.description}>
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
            {customized && (
              <span
                data-testid={`llm-param-${param.name}-customized`}
                className="text-[10px] text-amber-300/90 border border-amber-500/40 rounded-full px-1.5 py-px"
              >
                {t('prototypeSync_customizedBadge')}
              </span>
            )}
            {customized && onResetField && (
              <button
                type="button"
                data-testid={`llm-param-${param.name}-reset`}
                onClick={() => onResetField(fieldId)}
                disabled={disabled}
                className="text-[10px] text-cyan-400 hover:text-cyan-300 underline disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('prototypeSync_resetButton')}
              </button>
            )}
          </div>
        </div>
      );
    }
    case 'json_schema': {
      const text = current === undefined ? '' : JSON.stringify(current, null, 2);
      return (
        <div data-testid={`llm-param-${param.name}`}>
          {fieldHeader}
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
          {fieldHeader}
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
  customizedFields,
  onFieldEdited,
  onResetField,
  budgetCap,
}) => {
  const { t } = useLocalization();
  const compact = variant === 'compact';

  const visibleParams = useMemo(() => {
    if (!descriptor) return [];
    return getVisibleParameters(descriptor, config).map((param) =>
      // US-J9-16 : `maxTokens` clampé à la limite hard du descripteur (`limits.maxOutputTokens`)
      param.name === 'maxTokens'
        ? { ...param, max: Math.min(param.max ?? Number.MAX_SAFE_INTEGER, descriptor.limits.maxOutputTokens) }
        : param,
    );
  }, [descriptor, config]);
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
              customizedFields={customizedFields}
              onFieldEdited={onFieldEdited}
              onResetField={onResetField}
            />
          ))}
        </div>
      )}
      {budgetCap && (
        <div className="mt-4" data-testid="llm-budget-cap">
          <label
            htmlFor="llm-budget-cap-maxCostUsd"
            className={`block font-medium text-gray-300 ${compact ? 'text-xs mb-1' : 'text-sm mb-2'}`}
          >
            {t('llmConfigForm_maxCostUsd')}
          </label>
          <input
            id="llm-budget-cap-maxCostUsd"
            type="number"
            min={0}
            step={0.01}
            value={budgetCap.value ?? ''}
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value;
              budgetCap.onChange(raw === '' ? undefined : Number(raw));
            }}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded text-white focus:border-cyan-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 text-sm"
          />
          <p className="text-gray-500 mt-1 text-xs">{t('llmConfigForm_maxCostUsdHint')}</p>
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
