import { ScanCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE_NAME, ok, badRequest, serverError } from './_shared.mjs';

// Report types:
//   figures-by-scale    - count of miniatures grouped by scale
//   figures-by-period   - count of miniatures grouped by period
//   collection-value    - estimated USD value per collection (painting + base + flocking cost rollup)
//   inventory-summary   - total counts by category
//   value-by-army       - figure price + paint + base + flocking cost per army (AUD)
//   recent-armies       - most recently added/edited armies, newest first

export const handler = async (event) => {
  const pathParams = event.pathParameters || {};
  const reportType = pathParams.type;

  try {
    switch (reportType) {
      case 'figures-by-scale': return await figuresByScale();
      case 'figures-by-period': return await figuresByPeriod();
      case 'collection-value': return await collectionValue();
      case 'inventory-summary': return await inventorySummary();
      case 'value-by-army': return await valueByArmy();
      case 'recent-armies': return await recentArmies();
      default: return badRequest(`Unknown report type: ${reportType}. Valid types: figures-by-scale, figures-by-period, collection-value, inventory-summary, value-by-army, recent-armies`);
    }
  } catch (err) {
    return serverError(err);
  }
};

async function scanAllItems() {
  const items = [];
  let lastKey;
  do {
    const result = await ddb.send(new ScanCommand({
      TableName: TABLE_NAME,
      FilterExpression: 'begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':skPrefix': 'ITEM#' },
      ExclusiveStartKey: lastKey,
    }));
    items.push(...(result.Items || []));
    lastKey = result.LastEvaluatedKey;
  } while (lastKey);
  return items;
}

async function scanAllCosts(prefix) {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(PK, :prefix)',
    ExpressionAttributeValues: { ':prefix': prefix },
  }));
  return result.Items || [];
}

async function scanFlockingCosts() {
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE_NAME,
    KeyConditionExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': 'FLOCKCOST' },
  }));
  return result.Items || [];
}

function figsPerBase(item) {
  if (item.figures?.length) return item.figures.reduce((s, f) => s + (f.quantity || 0), 0);
  return item.quantity || 1;
}

async function figuresByScale() {
  const items = await scanAllItems();
  const miniatures = items.filter(i => i.category === 'MINIATURE');

  const grouped = {};
  for (const item of miniatures) {
    const key = item.scaleName || item.scaleId || 'Unknown';
    const totalFigs = (item.numberBases || 0) * figsPerBase(item);
    grouped[key] = (grouped[key] || 0) + totalFigs;
  }

  const rows = Object.entries(grouped)
    .map(([scale, count]) => ({ scale, count }))
    .sort((a, b) => b.count - a.count);

  const totalFigures = miniatures.reduce((s, i) => s + (i.numberBases || 0) * figsPerBase(i), 0);
  return ok({ reportType: 'figures-by-scale', rows, totalFigures });
}

async function figuresByPeriod() {
  const [items, groupsData] = await Promise.all([scanAllItems(), scanAllGroups()]);
  const miniatures = items.filter(i => i.category === 'MINIATURE');

  const groupMap = {};
  for (const group of groupsData) groupMap[group.id] = group;

  const grouped = {};
  for (const item of miniatures) {
    const group = groupMap[item.groupId];
    const key = group?.periodName || group?.periodId || 'Unknown';
    const totalFigs = (item.numberBases || 0) * figsPerBase(item);
    grouped[key] = (grouped[key] || 0) + totalFigs;
  }

  const rows = Object.entries(grouped)
    .map(([period, count]) => ({ period, count }))
    .sort((a, b) => b.count - a.count);

  const totalFigures = miniatures.reduce((s, i) => s + (i.numberBases || 0) * figsPerBase(i), 0);
  return ok({ reportType: 'figures-by-period', rows, totalFigures });
}

async function collectionValue() {
  const [items, figureCosts, paintCosts, basingCosts, flockingCostsData, exchangeRatesData, collectionsData] = await Promise.all([
    scanAllItems(),
    scanAllCosts('FIGURECOST#'),
    scanAllCosts('PAINTCOST#'),
    scanAllCosts('BASECOST#'),
    scanFlockingCosts(),
    scanExchangeRates(),
    scanAllCollections(),
  ]);

  const rateMap = { AUD: 1.0 };
  for (const er of exchangeRatesData) rateMap[er.currencyCode] = er.rateToAUD;

  const figureMap = {};
  for (const fc of figureCosts) {
    figureMap[`${fc.manufacturerId}|${fc.scaleId}|${fc.materialId}|${fc.figureTypeId}`] = fc;
  }
  const paintMap = {};
  for (const pc of paintCosts) {
    paintMap[`${pc.scaleId}|${pc.figureTypeId}|${pc.qualityId}`] = pc;
  }
  const baseMap = {};
  for (const bc of basingCosts) {
    baseMap[`${bc.materialId}|${bc.sizeId}`] = bc.costAUD;
  }
  const flockingMap = {};
  for (const fc of flockingCostsData) {
    flockingMap[fc.sizeId] = fc.costAUD;
  }

  const collectionNameMap = {};
  for (const c of collectionsData) {
    if (c.id) collectionNameMap[c.id] = c.name || c.id;
  }

  const collections = {};
  for (const item of items) {
    const colId = item.collectionId || 'unknown';
    if (!collections[colId]) collections[colId] = { collectionId: colId, collectionName: collectionNameMap[colId] || colId, items: 0, totalValueAUD: 0 };
    collections[colId].items++;

    if (item.category === 'MINIATURE') {
      const nb = item.numberBases || 0;
      const figs = item.figures?.length
        ? item.figures
        : [{ figureTypeId: item.figureTypeId, quantity: item.quantity || 1 }];
      for (const fig of figs) {
        const totalFigs = (fig.quantity || 0) * nb;
        const fc = figureMap[`${item.manufacturerId}|${item.scaleId}|${item.figureMaterialId}|${fig.figureTypeId}`];
        if (fc) collections[colId].totalValueAUD += fc.cost * (rateMap[fc.currency] || 1) * totalFigs;
        const pc = paintMap[`${item.scaleId}|${fig.figureTypeId}|${item.paintQualityId}`];
        if (pc) collections[colId].totalValueAUD += pc.costUSD * (rateMap['USD'] || 1) * totalFigs;
      }
      if (item.baseMaterialId && item.baseSizeId) {
        const baseRate = baseMap[`${item.baseMaterialId}|${item.baseSizeId}`] || 0;
        collections[colId].totalValueAUD += baseRate * nb;
      }
      if (item.baseSizeId) {
        const flockRate = flockingMap[item.baseSizeId] || 0;
        collections[colId].totalValueAUD += flockRate * nb;
      }
    } else if (item.purchasePriceAmt) {
      const currency = item.purchasePriceCurrency || 'AUD';
      collections[colId].totalValueAUD += item.purchasePriceAmt * (rateMap[currency] || 1);
    }
  }

  return ok({ reportType: 'collection-value', collections: Object.values(collections) });
}

async function scanAllGroups() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'begins_with(SK, :skPrefix)',
    ExpressionAttributeValues: { ':skPrefix': 'GROUP#' },
  }));
  return result.Items || [];
}

async function scanAllCollections() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'SK = :sk',
    ExpressionAttributeValues: { ':sk': 'METADATA' },
  }));
  return result.Items || [];
}

async function scanExchangeRates() {
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE_NAME,
    KeyConditionExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': 'EXCHANGERATE' },
  }));
  return result.Items || [];
}

async function inventorySummary() {
  const items = await scanAllItems();
  const summary = {};
  let totalItems = 0;
  let totalQty = 0;

  for (const item of items) {
    const cat = item.category || 'OTHER';
    if (!summary[cat]) summary[cat] = { category: cat, itemCount: 0, totalQuantity: 0 };
    summary[cat].itemCount++;
    const qty = cat === 'MINIATURE'
      ? (item.numberBases || 0) * figsPerBase(item)
      : (item.quantity || 1);
    summary[cat].totalQuantity += qty;
    totalItems++;
    totalQty += qty;
  }

  return ok({ reportType: 'inventory-summary', categories: Object.values(summary), totalItems, totalQuantity: totalQty });
}

async function scanFigureTypes() {
  const result = await ddb.send(new ScanCommand({
    TableName: TABLE_NAME,
    FilterExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': 'LOOKUP#FIGURETYPE' },
  }));
  return result.Items || [];
}

async function valueByArmy() {
  const [items, figureCostsData, paintCostsData, basingCostsData, flockingCostsData, exchangeRatesData, groupsData, collectionsData, figureTypesData] = await Promise.all([
    scanAllItems(),
    scanAllCosts('FIGURECOST#'),
    scanAllCosts('PAINTCOST#'),
    scanAllCosts('BASECOST#'),
    scanFlockingCosts(),
    scanExchangeRates(),
    scanAllGroups(),
    scanAllCollections(),
    scanFigureTypes(),
  ]);

  const figureTypeAbbrevMap = {};
  for (const ft of figureTypesData) {
    figureTypeAbbrevMap[ft.id] = ft.abbreviation || ft.label || ft.id;
  }

  const figureMap = {};
  for (const fc of figureCostsData) {
    figureMap[`${fc.manufacturerId}|${fc.scaleId}|${fc.materialId}|${fc.figureTypeId}`] = fc;
  }
  const paintMap = {};
  for (const pc of paintCostsData) {
    paintMap[`${pc.scaleId}|${pc.figureTypeId}|${pc.qualityId}`] = pc;
  }
  const baseMap = {};
  for (const bc of basingCostsData) {
    baseMap[`${bc.materialId}|${bc.sizeId}`] = bc.costAUD;
  }
  const flockingMap = {};
  for (const fc of flockingCostsData) {
    flockingMap[fc.sizeId] = fc.costAUD;
  }
  const rateMap = { AUD: 1.0 };
  for (const er of exchangeRatesData) {
    rateMap[er.currencyCode] = er.rateToAUD;
  }

  const collectionMap = {};
  for (const c of collectionsData) {
    if (c.id) collectionMap[c.id] = c;
  }

  const itemsByGroup = {};
  for (const item of items) {
    if (!itemsByGroup[item.groupId]) itemsByGroup[item.groupId] = [];
    itemsByGroup[item.groupId].push(item);
  }

  const armies = [];
  for (const group of groupsData) {
    const collection = collectionMap[group.collectionId];
    if (!collection || collection.category !== 'MINIATURE') continue;

    const miniatures = (itemsByGroup[group.id] || []).filter(i => i.category === 'MINIATURE');
    const postageInboundAUD = group.postageInboundAmt ? group.postageInboundAmt * (rateMap[group.postageInboundCurrency || 'AUD'] || 1) : 0;
    const postageReturnAUD = group.postageReturnAmt ? group.postageReturnAmt * (rateMap[group.postageReturnCurrency || 'AUD'] || 1) : 0;
    let totalFigureCostAUD = 0, totalPaintCostAUD = 0, totalBaseCostAUD = 0, totalFlockingCostAUD = 0;

    const itemRows = miniatures.map(item => {
      const nb = item.numberBases || 0;
      const figs = item.figures?.length
        ? item.figures
        : [{ figureTypeId: item.figureTypeId, figureTypeName: item.figureTypeName, quantity: item.quantity || 1 }];
      let figureCostAUD = 0, paintCostAUD = 0;
      for (const fig of figs) {
        const totalFigs = (fig.quantity || 0) * nb;
        const fc = figureMap[`${item.manufacturerId}|${item.scaleId}|${item.figureMaterialId}|${fig.figureTypeId}`];
        if (fc) figureCostAUD += fc.cost * (rateMap[fc.currency] || 1) * totalFigs;
        const pc = paintMap[`${item.scaleId}|${fig.figureTypeId}|${item.paintQualityId}`];
        if (pc) paintCostAUD += pc.costUSD * (rateMap['USD'] || 1) * totalFigs;
      }
      const baseCostAUD = (item.baseMaterialId && item.baseSizeId)
        ? (baseMap[`${item.baseMaterialId}|${item.baseSizeId}`] || 0) * nb : 0;
      const flockingCostAUD = item.baseSizeId
        ? (flockingMap[item.baseSizeId] || 0) * nb : 0;
      totalFigureCostAUD += figureCostAUD;
      totalPaintCostAUD += paintCostAUD;
      totalBaseCostAUD += baseCostAUD;
      totalFlockingCostAUD += flockingCostAUD;
      const figureTypeName = figs.map(f => `${f.quantity} × ${figureTypeAbbrevMap[f.figureTypeId] || f.figureTypeName || f.figureTypeId}`).join(' & ');
      const totalFigures = figs.reduce((s, f) => s + (f.quantity || 0), 0) * nb;
      return {
        name: item.name, totalFigures, numberBases: nb,
        scaleName: item.scaleName || '', figureTypeName,
        manufacturerName: item.manufacturerName || '',
        figureCostAUD, paintCostAUD, baseCostAUD, flockingCostAUD,
        totalAUD: figureCostAUD + paintCostAUD + baseCostAUD + flockingCostAUD,
      };
    });

    armies.push({
      groupId: group.id, groupName: group.name, collectionName: collection.name,
      totalFigureCostAUD, totalPaintCostAUD, totalBaseCostAUD, totalFlockingCostAUD,
      postageInboundAUD, postageReturnAUD,
      totalAUD: totalFigureCostAUD + totalPaintCostAUD + totalBaseCostAUD + totalFlockingCostAUD + postageInboundAUD + postageReturnAUD,
      items: itemRows,
    });
  }

  armies.sort((a, b) => b.totalAUD - a.totalAUD);
  return ok({ reportType: 'value-by-army', armies });
}

const RECENT_ARMIES_LIMIT = 8;

async function recentArmies() {
  const [groupsData, collectionsData] = await Promise.all([scanAllGroups(), scanAllCollections()]);

  const collectionMap = {};
  for (const c of collectionsData) {
    if (c.id) collectionMap[c.id] = c;
  }

  const armies = groupsData
    .filter(g => collectionMap[g.collectionId]?.category === 'MINIATURE')
    .map(g => ({
      groupId: g.id,
      groupName: g.name,
      collectionId: g.collectionId,
      collectionName: collectionMap[g.collectionId]?.name || g.collectionId,
      updatedAt: g.updatedAt || g.createdAt,
    }))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .slice(0, RECENT_ARMIES_LIMIT);

  return ok({ reportType: 'recent-armies', armies });
}
