import React, { useState, useEffect } from 'react';
import { getReport } from '../../api/client.js';
import { useToast } from '../Toast.jsx';
import { useSort } from '../../utils/useSort.js';

const REPORTS = [
  { key: 'inventory-summary',  label: '📋 Inventory Summary',     desc: 'Total counts by hobby category' },
  { key: 'figures-by-scale',   label: '📐 Figures by Scale',       desc: 'How many miniatures per scale' },
  { key: 'figures-by-period',  label: '🗓 Figures by Period',       desc: 'How many miniatures per historical period' },
  { key: 'collection-value',   label: '💵 Collection Value',        desc: 'Estimated AUD value by collection (painting + base + flocking)' },
  { key: 'value-by-army',     label: '🪖 Value by Army',           desc: 'Figure price, paint, base and flocking cost per army (AUD)' },
  { key: 'all-army-values',  label: '📊 All Army Values',         desc: 'The Value by Army summary for every army in the collection' },
];

export default function ReportsView() {
  const [activeReport, setActiveReport] = useState('inventory-summary');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  useEffect(() => { runReport(activeReport); }, [activeReport]);

  async function runReport(key) {
    setLoading(true);
    setData(null);
    try {
      // 'all-army-values' reuses the value-by-army data (it already covers every army);
      // only how it's rendered differs, so re-tag reportType to route to the right view.
      const fetchType = key === 'all-army-values' ? 'value-by-army' : key;
      const result = await getReport(fetchType);
      setData({ ...result, reportType: key });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
      {/* Report selector */}
      <div style={{ width: 200, background: 'var(--bg2)', borderRight: '1px solid var(--border)', flexShrink: 0, padding: '12px 0' }}>
        {REPORTS.map(r => (
          <div
            key={r.key}
            style={{
              padding: '10px 14px', cursor: 'pointer', fontSize: 13,
              borderLeft: `3px solid ${activeReport === r.key ? 'var(--accent)' : 'transparent'}`,
              background: activeReport === r.key ? 'rgba(233,69,96,0.08)' : 'transparent',
              color: activeReport === r.key ? 'var(--text)' : 'var(--text-muted)',
            }}
            onClick={() => setActiveReport(r.key)}
          >
            <div>{r.label}</div>
            <div style={{ fontSize: 11, marginTop: 2, opacity: 0.7 }}>{r.desc}</div>
          </div>
        ))}
      </div>

      {/* Results */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div className="panel-header">
          <span className="panel-title">{REPORTS.find(r => r.key === activeReport)?.label}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => runReport(activeReport)}>↻ Refresh</button>
        </div>
        <div className="panel-body">
          {loading && <div className="loading-center"><div className="spinner" /></div>}
          {!loading && data && <ReportResult data={data} />}
        </div>
      </div>
    </div>
  );
}

function ReportResult({ data }) {
  if (data.reportType === 'inventory-summary') {
    return <InventorySummaryResult data={data} />;
  }

  if (data.reportType === 'figures-by-scale' || data.reportType === 'figures-by-period') {
    return <FiguresByResult data={data} />;
  }

  if (data.reportType === 'collection-value') {
    return <CollectionValueResult data={data} />;
  }

  if (data.reportType === 'value-by-army') {
    return <ValueByArmyResult key={data.armies?.map(a => a.groupId).join()} data={data} />;
  }

  if (data.reportType === 'all-army-values') {
    return <AllArmyValuesResult data={data} />;
  }

  return <pre style={{ fontSize: 12, color: 'var(--text-muted)' }}>{JSON.stringify(data, null, 2)}</pre>;
}

function InventorySummaryResult({ data }) {
  const sort = useSort(data.categories || [], null);
  const rows = sort.sortRows((c, key) => c[key]);
  return (
    <>
      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card"><div className="stat-value">{data.totalItems}</div><div className="stat-label">Item Lines</div></div>
        <div className="stat-card"><div className="stat-value">{data.totalQuantity}</div><div className="stat-label">Total Qty</div></div>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th {...sort.thProps('category')}>Category{sort.indicator('category')}</th>
            <th {...sort.thProps('itemCount')}>Item Lines{sort.indicator('itemCount')}</th>
            <th {...sort.thProps('totalQuantity')}>Total Qty{sort.indicator('totalQuantity')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(c => (
            <tr key={c.category}>
              <td>{c.category}</td>
              <td>{c.itemCount}</td>
              <td>{c.totalQuantity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function FiguresByResult({ data }) {
  const rowKey = data.reportType === 'figures-by-scale' ? 'scale' : 'period';
  const sort = useSort(data.rows || [], null);
  const rows = sort.sortRows((r, key) => r[key]);
  return (
    <>
      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card"><div className="stat-value">{data.totalFigures}</div><div className="stat-label">Total Figures</div></div>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th style={{ textTransform: 'capitalize' }} {...sort.thProps(rowKey)}>{rowKey}{sort.indicator(rowKey)}</th>
            <th {...sort.thProps('count')}>Count{sort.indicator('count')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><td>{r[rowKey]}</td><td>{r.count}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function CollectionValueResult({ data }) {
  const total = (data.collections || []).reduce((s, c) => s + (c.totalValueAUD || 0), 0);
  const sort = useSort(data.collections || [], null);
  const rows = sort.sortRows((c, key) => key === 'collectionName' ? (c.collectionName || c.collectionId) : c[key]);
  return (
    <>
      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card"><div className="stat-value">${total.toFixed(0)}</div><div className="stat-label">Total AUD Value</div></div>
      </div>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
        Based on commercial painting rates + base and flocking costs. Requires paint quality and basing to be set on items and cost rates to be configured.
      </p>
      <table className="data-table">
        <thead>
          <tr>
            <th {...sort.thProps('collectionName')}>Collection{sort.indicator('collectionName')}</th>
            <th {...sort.thProps('items')}>Items{sort.indicator('items')}</th>
            <th {...sort.thProps('totalValueAUD')}>Est. Value (AUD){sort.indicator('totalValueAUD')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(c => (
            <tr key={c.collectionId}>
              <td>{c.collectionName || c.collectionId}</td>
              <td>{c.items}</td>
              <td>${(c.totalValueAUD || 0).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function ValueByArmyResult({ data }) {
  const [selectedGroupId, setSelectedGroupId] = useState(data.armies?.[0]?.groupId || null);
  const army = data.armies?.find(a => a.groupId === selectedGroupId) || null;

  if (!data.armies?.length) {
    return <p style={{ color: 'var(--text-muted)' }}>No miniature armies found.</p>;
  }

  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <select
          className="form-control"
          style={{ maxWidth: 360 }}
          value={selectedGroupId || ''}
          onChange={e => setSelectedGroupId(e.target.value)}
        >
          {data.armies.map(a => (
            <option key={a.groupId} value={a.groupId}>
              {a.groupName} — {a.collectionName}
            </option>
          ))}
        </select>
      </div>

      {army && (
        <>
          <div className="stats-row" style={{ marginBottom: 16 }}>
            <div className="stat-card">
              <div className="stat-value">${army.totalFigureCostAUD.toFixed(0)}</div>
              <div className="stat-label">Figure Cost (AUD)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${army.totalPaintCostAUD.toFixed(0)}</div>
              <div className="stat-label">Paint Cost (AUD)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${army.totalBaseCostAUD.toFixed(0)}</div>
              <div className="stat-label">Base Cost (AUD)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${army.totalFlockingCostAUD.toFixed(0)}</div>
              <div className="stat-label">Flocking Cost (AUD)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${(army.postageInboundAUD || 0).toFixed(0)}</div>
              <div className="stat-label">Postage from Fig Seller (AUD)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${(army.postageReturnAUD || 0).toFixed(0)}</div>
              <div className="stat-label">Return Postage to Painters (AUD)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${army.totalAUD.toFixed(0)}</div>
              <div className="stat-label">Total (AUD)</div>
            </div>
          </div>

          {army.items.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No miniature items in this army.</p>
          ) : (
            <ArmyItemsTable items={army.items} />
          )}
        </>
      )}
    </>
  );
}

function ArmyItemsTable({ items }) {
  const sort = useSort(items, null);
  const rows = sort.sortRows((item, key) => item[key]);
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th {...sort.thProps('name')}>Item{sort.indicator('name')}</th>
          <th {...sort.thProps('totalFigures')}>Total Figs{sort.indicator('totalFigures')}</th>
          <th {...sort.thProps('numberBases')}>Bases{sort.indicator('numberBases')}</th>
          <th {...sort.thProps('figureTypeName')}>Composition{sort.indicator('figureTypeName')}</th>
          <th {...sort.thProps('figureCostAUD')}>Figure Cost (AUD){sort.indicator('figureCostAUD')}</th>
          <th {...sort.thProps('paintCostAUD')}>Paint Cost (AUD){sort.indicator('paintCostAUD')}</th>
          <th {...sort.thProps('baseCostAUD')}>Base Cost (AUD){sort.indicator('baseCostAUD')}</th>
          <th {...sort.thProps('flockingCostAUD')}>Flocking Cost (AUD){sort.indicator('flockingCostAUD')}</th>
          <th {...sort.thProps('totalAUD')}>Total (AUD){sort.indicator('totalAUD')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((item, i) => (
          <tr key={i}>
            <td>{item.name}</td>
            <td>{item.totalFigures}</td>
            <td>{item.numberBases}</td>
            <td>{item.figureTypeName}</td>
            <td>${item.figureCostAUD.toFixed(2)}</td>
            <td>${item.paintCostAUD.toFixed(2)}</td>
            <td>${item.baseCostAUD.toFixed(2)}</td>
            <td>${item.flockingCostAUD.toFixed(2)}</td>
            <td>${item.totalAUD.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AllArmyValuesResult({ data }) {
  const armies = data.armies || [];

  if (!armies.length) {
    return <p style={{ color: 'var(--text-muted)' }}>No miniature armies found.</p>;
  }

  const totals = armies.reduce((acc, a) => ({
    figure: acc.figure + a.totalFigureCostAUD,
    paint: acc.paint + a.totalPaintCostAUD,
    base: acc.base + a.totalBaseCostAUD,
    flocking: acc.flocking + a.totalFlockingCostAUD,
    postageIn: acc.postageIn + (a.postageInboundAUD || 0),
    postageReturn: acc.postageReturn + (a.postageReturnAUD || 0),
    total: acc.total + a.totalAUD,
  }), { figure: 0, paint: 0, base: 0, flocking: 0, postageIn: 0, postageReturn: 0, total: 0 });

  return (
    <>
      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card">
          <div className="stat-value">${totals.figure.toFixed(0)}</div>
          <div className="stat-label">Figure Cost (AUD)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">${totals.paint.toFixed(0)}</div>
          <div className="stat-label">Paint Cost (AUD)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">${totals.base.toFixed(0)}</div>
          <div className="stat-label">Base Cost (AUD)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">${totals.flocking.toFixed(0)}</div>
          <div className="stat-label">Flocking Cost (AUD)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">${totals.postageIn.toFixed(0)}</div>
          <div className="stat-label">Postage from Fig Seller (AUD)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">${totals.postageReturn.toFixed(0)}</div>
          <div className="stat-label">Return Postage to Painters (AUD)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">${totals.total.toFixed(0)}</div>
          <div className="stat-label">Total (AUD)</div>
        </div>
      </div>

      <AllArmyValuesTable armies={armies} />
    </>
  );
}

function AllArmyValuesTable({ armies }) {
  const sort = useSort(armies, null);
  const rows = sort.sortRows((a, key) => a[key]);
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th {...sort.thProps('groupName')}>Army{sort.indicator('groupName')}</th>
          <th {...sort.thProps('collectionName')}>Collection{sort.indicator('collectionName')}</th>
          <th {...sort.thProps('totalFigureCostAUD')}>Figure Cost (AUD){sort.indicator('totalFigureCostAUD')}</th>
          <th {...sort.thProps('totalPaintCostAUD')}>Paint Cost (AUD){sort.indicator('totalPaintCostAUD')}</th>
          <th {...sort.thProps('totalBaseCostAUD')}>Base Cost (AUD){sort.indicator('totalBaseCostAUD')}</th>
          <th {...sort.thProps('totalFlockingCostAUD')}>Flocking Cost (AUD){sort.indicator('totalFlockingCostAUD')}</th>
          <th {...sort.thProps('postageInboundAUD')}>Postage from Fig Seller (AUD){sort.indicator('postageInboundAUD')}</th>
          <th {...sort.thProps('postageReturnAUD')}>Return Postage to Painters (AUD){sort.indicator('postageReturnAUD')}</th>
          <th {...sort.thProps('totalAUD')}>Total (AUD){sort.indicator('totalAUD')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(a => (
          <tr key={a.groupId}>
            <td>{a.groupName}</td>
            <td>{a.collectionName}</td>
            <td>${a.totalFigureCostAUD.toFixed(2)}</td>
            <td>${a.totalPaintCostAUD.toFixed(2)}</td>
            <td>${a.totalBaseCostAUD.toFixed(2)}</td>
            <td>${a.totalFlockingCostAUD.toFixed(2)}</td>
            <td>${(a.postageInboundAUD || 0).toFixed(2)}</td>
            <td>${(a.postageReturnAUD || 0).toFixed(2)}</td>
            <td>${a.totalAUD.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
