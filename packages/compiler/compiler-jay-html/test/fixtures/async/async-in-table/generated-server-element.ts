import { escapeHtml, type ServerRenderContext } from '@jay-framework/ssr-runtime';

export interface AsyncInTableViewState {
    rows: Promise<string>;
    cells: Promise<string>;
    note: Promise<string>;
    choice: Promise<string>;
    label: Promise<string>;
}

export function renderToStream(vs: AsyncInTableViewState, ctx: ServerRenderContext): void {
    const { write: w, onAsync } = ctx;
    w('<div');
    w(' jay-coordinate="S0/0">');
    w('<table');
    w('>');
    w('<tbody');
    w(' jay-coordinate="S0/0/0/0">');
    w('<tr');
    w(' jay-async="rows:pending"');
    w(' jay-coordinate="S0/0/0/0/0">');
    w('<td');
    w('>');
    w('Loading rows');
    w('</td>');
    w('</tr>');
    onAsync(vs.rows, 'rows', {
        resolved: (vs1) =>
            '<tr' +
            ' jay-coordinate="S0/0/0/0/1">' +
            '<td' +
            ' jay-coordinate="S0/0/0/0/1/0">' +
            escapeHtml(String(vs1)) +
            '</td>' +
            '</tr>',
        rejected: () => '<template></template>',
    });
    w('</tbody>');
    w('</table>');
    w('<table');
    w('>');
    w('<tbody');
    w(' jay-coordinate="S0/0/1/0">');
    w('<template jay-async="cells:pending"></template>');
    onAsync(vs.cells, 'cells', {
        resolved: (vs1) =>
            '<tr' +
            ' jay-coordinate="S0/0/1/0/0">' +
            '<td' +
            ' jay-coordinate="S0/0/1/0/0/0">' +
            escapeHtml(String(vs1)) +
            '</td>' +
            '</tr>',
        rejected: () => '<template></template>',
    });
    w('</tbody>');
    w('</table>');
    w('<p');
    w(' jay-coordinate="S0/0/2">');
    w('<span');
    w(' jay-async="note:pending"');
    w(' jay-coordinate="S0/0/2/0">');
    w('Loading note');
    w('</span>');
    onAsync(vs.note, 'note', {
        resolved: (vs1) =>
            '<span' + ' jay-coordinate="S0/0/2/1">' + escapeHtml(String(vs1)) + '</span>',
        rejected: () => '<template></template>',
    });
    w(' after');
    w('</p>');
    w('<select');
    w(' jay-coordinate="S0/0/3">');
    w('<option');
    w(' jay-async="choice:pending"');
    w(' jay-coordinate="S0/0/3/0">');
    w('Loading choice');
    w('</option>');
    onAsync(vs.choice, 'choice', {
        resolved: (vs1) =>
            '<option' + ' jay-coordinate="S0/0/3/1">' + escapeHtml(String(vs1)) + '</option>',
        rejected: () => '<template></template>',
    });
    w('</select>');
    w('<svg');
    w(' jay-coordinate="S0/0/4">');
    w('<text');
    w(' jay-async="label:pending"');
    w(' jay-coordinate="S0/0/4/0">');
    w('Loading label');
    w('</text>');
    onAsync(vs.label, 'label', {
        resolved: (vs1) =>
            '<text' + ' jay-coordinate="S0/0/4/1">' + escapeHtml(String(vs1)) + '</text>',
        rejected: () => '<template></template>',
    });
    w('</svg>');
    w('</div>');
}
