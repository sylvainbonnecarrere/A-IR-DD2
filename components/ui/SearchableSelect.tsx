import { useMemo, useState } from 'react';

export interface SearchableSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  id: string;
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  /** Libellé du champ de recherche au-dessus du select (i18n côté appelant). */
  searchPlaceholder?: string;
  placeholder?: string;
  disabled?: boolean;
  label?: string;
  className?: string;
  selectClassName?: string;
  inputClassName?: string;
  'aria-label'?: string;
}

/**
 * Select natif + champ de recherche filtrant les options, triées par ordre alphabétique (fr).
 *
 * Spec UX QA 2026-12-07 : sur toutes les modales de configuration LLM (modèles, providers,
 * capabilities), les listes doivent être (1) triées alphabétiquement et (2) filtrables via un
 * formulaire de recherche — il y a parfois beaucoup de modèles.
 *
 * Implémentation volontairement en <select> natif + input de filtre (et non combobox custom) :
 * accessible clavier par défaut, testable en jsdom, aucun risque de régression de comportement.
 */
export function SearchableSelect({
  id,
  options,
  value,
  onChange,
  searchPlaceholder = 'Rechercher…',
  placeholder,
  disabled = false,
  label,
  className = '',
  selectClassName = 'w-full p-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50',
  inputClassName = 'w-full p-2 mb-1 bg-gray-800 border border-gray-600 rounded-md text-sm text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50',
  'aria-label': ariaLabel,
}: SearchableSelectProps) {
  const [query, setQuery] = useState('');

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('fr');
    const filtered = q ? options.filter((o) => o.label.toLocaleLowerCase('fr').includes(q)) : options;
    // Tri alphabétique FR stable, insensible à la casse ; les options disabled restent triées aussi.
    return [...filtered].sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base', numeric: true }));
  }, [options, query]);

  const selectId = `${id}-select`;
  const inputId = `${id}-search`;

  return (
    <div className={className} data-testid={`${id}-searchable`}>
      {label && (
        <label htmlFor={selectId} className="block text-sm font-medium text-gray-300 mb-1">
          {label}
        </label>
      )}
      <input
        id={inputId}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={searchPlaceholder}
        disabled={disabled}
        aria-label={ariaLabel ?? searchPlaceholder}
        aria-controls={selectId}
        className={inputClassName}
        data-testid={`${id}-search-input`}
      />
      <select
        id={selectId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={selectClassName}
        data-testid={`${id}-select`}
      >
        {placeholder !== undefined && (
          <option value="" disabled={value !== ''}>
            {placeholder}
          </option>
        )}
        {visibleOptions.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      {query.trim() !== '' && visibleOptions.length === 0 && (
        <p className="mt-1 text-xs text-gray-400" role="status" data-testid={`${id}-no-result`}>
          {searchPlaceholder}
        </p>
      )}
    </div>
  );
}

export default SearchableSelect;
