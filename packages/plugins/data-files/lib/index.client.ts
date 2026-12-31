import { makeJayStackComponent } from '@jay-framework/fullstack-component';
import type { DataItemProps } from './components/data-item.js';
import type { DataListProps } from './components/data-list.js';

// The browser imports the component of each <jay:…> region. These render on the server only, so here they have
// no code, and nothing of Node.js.
export const dataItem = makeJayStackComponent().withProps<DataItemProps>();
export const dataList = makeJayStackComponent().withProps<DataListProps>();
