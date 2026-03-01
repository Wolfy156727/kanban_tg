export interface SearchFilters {
  text: string[];
  assigned: string[];
  tags: string[];
  date?: 'overdue' | 'today' | 'week' | 'month' | 'none';
  listName?: string;
}

export function parseSearchQuery(query: string): SearchFilters {
  const filters: SearchFilters = {
    text: [],
    assigned: [],
    tags: [],
  };

  // Pattern to match key:value, key:"value with spaces", or free text
  // (assigned|tag|date|list):"([^"]+)" | (assigned|tag|date|list):(\S+) | "([^"]+)" | (\S+)
  const pattern = /(assigned|tag|date|list):"([^"]+)"|(assigned|tag|date|list):(\S+)|"([^"]+)"|(\S+)/gi;
  
  let match;
  while ((match = pattern.exec(query)) !== null) {
    const key = (match[1] || match[3])?.toLowerCase();
    const val = match[2] || match[4] || match[5] || match[6];

    if (!val) continue;

    if (key === 'assigned') {
      filters.assigned.push(val);
    } else if (key === 'tag') {
      filters.tags.push(val);
    } else if (key === 'date') {
      filters.date = val.toLowerCase() as any;
    } else if (key === 'list') {
      filters.listName = val;
    } else {
      filters.text.push(val);
    }
  }

  return filters;
}
