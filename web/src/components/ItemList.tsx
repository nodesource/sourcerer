import type { FlatItem } from '../data/loadChecklist';
import { PrioritySwatch } from './PriorityTag';

export function ItemList({
  items,
  selectedItemId,
  onSelect,
}: {
  items: FlatItem[];
  selectedItemId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="item-list">
      <div className="item-list-header">{items.length} item{items.length === 1 ? '' : 's'}</div>
      <div className="item-list-body">
        {items.map(({ item, section }) => (
          <button
            type="button"
            key={item.id}
            className={`item-row${item.id === selectedItemId ? ' item-row-selected' : ''}`}
            onClick={() => onSelect(item.id)}
          >
            <PrioritySwatch priority={item.priority} />
            <span className="item-row-text">
              <span className="item-row-title">{item.title}</span>
              <span className="item-row-section">{section.title}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
