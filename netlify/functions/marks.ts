// The legacy endpoint no longer accepts spreadsheet identifiers.
export default async function marks() {
  return new Response('Use the authenticated records service.', { status: 410 });
}
