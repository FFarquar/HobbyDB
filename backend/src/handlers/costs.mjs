import { QueryCommand, PutCommand, DeleteCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE_NAME, ok, noContent, badRequest, serverError, now, requireAdmin } from './_shared.mjs';

// Paint cost matrix:    PK: PAINTCOST#<scaleId>#<figureTypeId>                    SK: QUALITY#<qualityId>
// Base material cost matrix: PK: BASECOST#<materialId>                            SK: SIZE#<sizeId>
// Flocking cost matrix: PK: FLOCKCOST                                             SK: SIZE#<sizeId>
// Exchange rates:       PK: EXCHANGERATE                                           SK: CURRENCY#<code>
// Figure cost matrix:   PK: FIGURECOST#<manufacturerId>#<scaleId>#<materialId>    SK: FIGURETYPE#<figureTypeId>

export const handler = async (event) => {
  const method = event.httpMethod || event.requestContext?.http?.method;
  const path = event.rawPath || event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    if (path.includes('/costs/paintratenotes')) {
      if (method === 'GET') return await getPaintRateNotes();
      if (method === 'PUT') return await upsertPaintRateNote(event);
    }
    if (path.includes('/costs/paint')) {
      return method === 'GET' ? await getPaintCosts() : await upsertPaintCost(event);
    }
    if (path.includes('/costs/basing')) {
      return method === 'GET' ? await getBasingCosts() : await upsertBasingCost(event);
    }
    if (path.includes('/costs/flocking')) {
      return method === 'GET' ? await getFlockingCosts() : await upsertFlockingCost(event);
    }
    if (path.includes('/costs/exchange')) {
      if (method === 'GET') return await getExchangeRates();
      if (method === 'PUT') return await upsertExchangeRate(event);
      if (method === 'DELETE') return await deleteExchangeRate(pathParams.code, event);
    }
    if (path.includes('/costs/figure')) {
      if (method === 'GET') return await getFigureCosts();
      if (method === 'PUT') return await upsertFigureCost(event);
      if (method === 'DELETE') return await deleteFigureCost(event);
    }
    if (path.includes('/costs/mfrnotes')) {
      if (method === 'GET') return await getManufacturerNotes();
      if (method === 'PUT') return await upsertManufacturerNote(event);
    }
    if (path.includes('/costs/scalefiguretype')) {
      if (method === 'GET') return await getScaleFigureTypes();
      if (method === 'PUT') return await addScaleFigureType(event);
      if (method === 'DELETE') return await removeScaleFigureType(event);
    }
    return badRequest('Unknown cost endpoint');
  } catch (err) {
    return serverError(err);
  }
};

async function getPaintCosts() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': 'PAINTCOST#' },
  }));
  return ok(result.Items || []);
}

async function upsertPaintCost(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { scaleId, figureTypeId, qualityId, costUSD, notApplicable } = body;
  if (!scaleId || !figureTypeId || !qualityId) {
    return badRequest('scaleId, figureTypeId, and qualityId are required');
  }
  if (notApplicable === undefined && costUSD == null) {
    return badRequest('costUSD is required');
  }

  const item = {
    PK: `PAINTCOST#${scaleId}#${figureTypeId}`,
    SK: `QUALITY#${qualityId}`,
    scaleId,
    figureTypeId,
    qualityId,
    notApplicable: notApplicable === true,
    ...(notApplicable !== true && costUSD != null ? { costUSD: Number(costUSD) } : {}),
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

async function getExchangeRates() {
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE_NAME,
    KeyConditionExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': 'EXCHANGERATE' },
  }));
  return ok(result.Items || []);
}

async function upsertExchangeRate(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { currencyCode, name, rateToAUD } = body;
  if (!currencyCode || rateToAUD == null) return badRequest('currencyCode and rateToAUD are required');

  const code = currencyCode.toUpperCase();
  const item = {
    PK: 'EXCHANGERATE',
    SK: `CURRENCY#${code}`,
    currencyCode: code,
    name: name || code,
    rateToAUD: Number(rateToAUD),
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

async function deleteExchangeRate(code, event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };
  if (!code) return badRequest('currency code is required');

  await ddb.send(new DeleteCommand({
    TableName: TABLE_NAME,
    Key: { PK: 'EXCHANGERATE', SK: `CURRENCY#${code.toUpperCase()}` },
    ConditionExpression: 'attribute_exists(PK)',
  }));
  return noContent();
}

async function getFigureCosts() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': 'FIGURECOST#' },
  }));
  return ok(result.Items || []);
}

async function upsertFigureCost(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { manufacturerId, scaleId, figureTypeId, materialId, cost, currency } = body;
  if (!manufacturerId || !scaleId || !figureTypeId || !materialId || cost == null || !currency) {
    return badRequest('manufacturerId, scaleId, figureTypeId, materialId, cost, and currency are required');
  }

  const item = {
    PK: `FIGURECOST#${manufacturerId}#${scaleId}#${materialId}`,
    SK: `FIGURETYPE#${figureTypeId}`,
    manufacturerId,
    scaleId,
    materialId,
    figureTypeId,
    cost: Number(cost),
    currency: currency.toUpperCase(),
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

async function deleteFigureCost(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const qs = event.queryStringParameters || {};
  const { manufacturerId, scaleId, figureTypeId, materialId } = qs;
  if (!manufacturerId || !scaleId || !figureTypeId) {
    return badRequest('manufacturerId, scaleId, and figureTypeId query params are required');
  }

  // Legacy entries were keyed without materialId; new entries include it in the PK.
  const pk = materialId
    ? `FIGURECOST#${manufacturerId}#${scaleId}#${materialId}`
    : `FIGURECOST#${manufacturerId}#${scaleId}`;

  await ddb.send(new DeleteCommand({
    TableName: TABLE_NAME,
    Key: { PK: pk, SK: `FIGURETYPE#${figureTypeId}` },
    ConditionExpression: 'attribute_exists(PK)',
  }));
  return noContent();
}

async function getBasingCosts() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': 'BASECOST#' },
  }));
  return ok(result.Items || []);
}

async function upsertBasingCost(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { materialId, sizeId, costAUD } = body;
  if (!materialId || !sizeId || costAUD == null) {
    return badRequest('materialId, sizeId, and costAUD are required');
  }

  const item = {
    PK: `BASECOST#${materialId}`,
    SK: `SIZE#${sizeId}`,
    materialId,
    sizeId,
    costAUD: Number(costAUD),
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

async function getFlockingCosts() {
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE_NAME,
    KeyConditionExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': 'FLOCKCOST' },
  }));
  return ok(result.Items || []);
}

async function upsertFlockingCost(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { sizeId, costAUD } = body;
  if (!sizeId || costAUD == null) {
    return badRequest('sizeId and costAUD are required');
  }

  const item = {
    PK: 'FLOCKCOST',
    SK: `SIZE#${sizeId}`,
    sizeId,
    costAUD: Number(costAUD),
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

// Manufacturer pricing notes:  PK: MFRNOTES#<manufacturerId>   SK: NOTES
async function getManufacturerNotes() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': 'MFRNOTES#' },
  }));
  return ok(result.Items || []);
}

async function upsertManufacturerNote(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { manufacturerId, notes } = body;
  if (!manufacturerId) return badRequest('manufacturerId is required');

  const item = {
    PK: `MFRNOTES#${manufacturerId}`,
    SK: 'NOTES',
    manufacturerId,
    notes: notes || '',
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

// Scale ↔ Figure Type validity:  PK: SCALEFIGURETYPE#<scaleId>   SK: FIGURETYPE#<figureTypeId>
async function getScaleFigureTypes() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': 'SCALEFIGURETYPE#' },
  }));
  return ok(result.Items || []);
}

async function addScaleFigureType(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { scaleId, figureTypeId } = body;
  if (!scaleId || !figureTypeId) return badRequest('scaleId and figureTypeId are required');

  const item = {
    PK: `SCALEFIGURETYPE#${scaleId}`,
    SK: `FIGURETYPE#${figureTypeId}`,
    scaleId,
    figureTypeId,
    createdAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}

async function removeScaleFigureType(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const qs = event.queryStringParameters || {};
  const { scaleId, figureTypeId } = qs;
  if (!scaleId || !figureTypeId) return badRequest('scaleId and figureTypeId query params are required');

  await ddb.send(new DeleteCommand({
    TableName: TABLE_NAME,
    Key: {
      PK: `SCALEFIGURETYPE#${scaleId}`,
      SK: `FIGURETYPE#${figureTypeId}`,
    },
    ConditionExpression: 'attribute_exists(PK)',
  }));
  return noContent();
}

// Paint rate notes per scale:  PK: PAINTRATENOTES#<scaleId>   SK: NOTES
async function getPaintRateNotes() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': 'PAINTRATENOTES#' },
  }));
  return ok(result.Items || []);
}

async function upsertPaintRateNote(event) {
  if (!requireAdmin(event)) return { statusCode: 403, headers: {}, body: JSON.stringify({ message: 'Admin only' }) };

  const body = JSON.parse(event.body || '{}');
  const { scaleId, notes } = body;
  if (!scaleId) return badRequest('scaleId is required');

  const item = {
    PK: `PAINTRATENOTES#${scaleId}`,
    SK: 'NOTES',
    scaleId,
    notes: notes || '',
    updatedAt: now(),
  };

  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  return ok(item);
}
