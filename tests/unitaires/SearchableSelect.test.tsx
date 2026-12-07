import { fireEvent, render, screen } from '@testing-library/react';

import { SearchableSelect, type SearchableSelectOption } from '../../components/ui/SearchableSelect';

const OPTIONS: SearchableSelectOption[] = [
  { value: 'gemini-3-pro', label: 'Gemini 3 Pro' },
  { value: 'claude-opus', label: 'Claude Opus' },
  { value: 'gpt-5', label: 'GPT-5' },
  { value: 'glm-4.6', label: 'GLM 4.6' },
];

describe('SearchableSelect (spec UX QA 2026-12-07)', () => {
  it('trie les options par ordre alphabétique (fr, insensible à la casse)', () => {
    render(<SearchableSelect id="model" options={OPTIONS} value="gpt-5" onChange={() => undefined} />);
    const select = screen.getByTestId('model-select') as HTMLSelectElement;
    const labels = Array.from(select.options).map((o) => o.textContent);
    expect(labels).toEqual(['Claude Opus', 'Gemini 3 Pro', 'GLM 4.6', 'GPT-5']);
  });

  it('le champ de recherche filtre les options (insensible à la casse)', () => {
    render(<SearchableSelect id="model" options={OPTIONS} value="gpt-5" onChange={() => undefined} />);
    fireEvent.change(screen.getByTestId('model-search-input'), { target: { value: 'gem' } });
    const select = screen.getByTestId('model-select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['gemini-3-pro']);
  });

  it('appelle onChange avec la valeur choisie', () => {
    const onChange = jest.fn();
    render(<SearchableSelect id="model" options={OPTIONS} value="gpt-5" onChange={onChange} />);
    fireEvent.change(screen.getByTestId('model-select'), { target: { value: 'glm-4.6' } });
    expect(onChange).toHaveBeenCalledWith('glm-4.6');
  });

  it('affiche un état vide quand aucun résultat', () => {
    render(<SearchableSelect id="model" options={OPTIONS} value="gpt-5" onChange={() => undefined} />);
    fireEvent.change(screen.getByTestId('model-search-input'), { target: { value: 'zzzz' } });
    expect(screen.getByTestId('model-no-result')).toBeInTheDocument();
  });
});
