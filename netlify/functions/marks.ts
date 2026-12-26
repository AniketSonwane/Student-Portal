// The legacy endpoint no longer accepts spreadsheet identifiers.
export const handler = async () => ({statusCode:410,body:'Use the authenticated records service.'});