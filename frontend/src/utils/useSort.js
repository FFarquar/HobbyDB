import { useState, useMemo } from 'react';

// Generic click-to-sort helper for data tables. Give it rows and a per-column
// value accessor; it tracks which column is active and the direction, and
// returns the rows sorted accordingly plus helpers for rendering <th> headers.
export function useSort(rows, defaultKey = null, defaultDir = 'asc') {
  const [sortKey, setSortKey] = useState(defaultKey);
  const [sortDir, setSortDir] = useState(defaultDir);

  function requestSort(key) {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function indicator(key) {
    if (sortKey !== key) return '';
    return sortDir === 'asc' ? ' ▲' : ' ▼';
  }

  function thProps(key) {
    return {
      onClick: () => requestSort(key),
      style: { cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' },
    };
  }

  function applyTo(targetRows, getValue) {
    if (!sortKey || !targetRows) return targetRows;
    const copy = [...targetRows];
    copy.sort((a, b) => {
      let va = getValue(a, sortKey);
      let vb = getValue(b, sortKey);
      if (va == null) va = '';
      if (vb == null) vb = '';
      if (typeof va === 'string' && typeof vb === 'string') {
        const cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (va < vb) return sortDir === 'asc' ? -1 : 1;
      if (va > vb) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return copy;
  }

  function sortRows(getValue) {
    return applyTo(rows, getValue);
  }

  return { sortKey, sortDir, requestSort, indicator, thProps, sortRows, applyTo };
}

// Convenience: sort an array of plain row objects by accessing `row[key]`
// directly, memoized on the rows/sort state.
export function useSortedRows(rows, defaultKey = null, defaultDir = 'asc') {
  const sort = useSort(rows, defaultKey, defaultDir);
  const sorted = useMemo(() => sort.sortRows((row, key) => row[key]), [rows, sort.sortKey, sort.sortDir]);
  return { ...sort, rows: sorted };
}
