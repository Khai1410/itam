import { useEffect, useState } from 'react';
import { Select, Table, Spin, Descriptions, Tag, Button, Input, message } from 'antd';
import { SendOutlined, HistoryOutlined } from '@ant-design/icons';
import client from '../api/client';
import { useAuth } from '../auth.jsx';
import { ORG_LOGO_DATA_URI } from '../assets/orgLogo.js';
import ResizableTitle from '../components/ResizableTitle.jsx';

const INITIAL_ASSET_COLUMNS = [
  { title: 'Type', dataIndex: 'device_name', width: 110 },
  { title: 'Label', dataIndex: 'label', width: 110 },
  { title: 'Description', dataIndex: 'description', width: 220 },
  { title: 'Serial Number', dataIndex: 'serial_number', width: 160 },
  {
    title: 'Status',
    dataIndex: 'condition',
    width: 100,
    render: (v) => (v ? <Tag color={STATUS_COLORS[v] || 'default'}>{v}</Tag> : ''),
  },
];

const STATUS_COLORS = {
  'In Use': '#2a78d6',
  'In Stock': '#1baf7a',
  Damaged: '#fab219',
  Lost: '#d03b3b',
  Sold: '#8b8f9b',
  Warranty: '#4a3aa7',
};

// Org-specific sender details for the handover email — set via VITE_SENDER_* in .env
// (see .env.example). Falls back to placeholder values for a fresh, unconfigured clone.
const SENDER = {
  name: import.meta.env.VITE_SENDER_NAME || 'IT Support',
  title: import.meta.env.VITE_SENDER_TITLE || 'IT Support Engineer',
  address: import.meta.env.VITE_SENDER_ADDRESS || '',
  mobile: import.meta.env.VITE_SENDER_MOBILE || '',
  email: import.meta.env.VITE_SENDER_EMAIL || 'it-support@example.com',
  web: import.meta.env.VITE_SENDER_WEB || '',
};

const ORG_NAME = import.meta.env.VITE_ORG_NAME || 'Your Company';
const EMAIL_SUBJECT = `[${ORG_NAME} IT] Asset Assignment Confirmation`;
const RETRIEVAL_EMAIL_SUBJECT = `[${ORG_NAME} IT] Asset Retrieval Confirmation`;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function firstNameOf(fullName) {
  const name = (fullName || '').trim();
  const commaIdx = name.indexOf(',');
  if (commaIdx !== -1) {
    return name.slice(0, commaIdx).trim() || name;
  }
  const parts = name.split(/\s+/);
  return parts[parts.length - 1] || name;
}

function buildEmailHtml(employee, assets) {
  const rows = assets.length
    ? assets
        .map(
          (a) => `
      <tr>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.label)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.device_name)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.description)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.serial_number)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.location)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.condition)}</td>
      </tr>`
        )
        .join('')
    : `
      <tr><td colspan="6" style="padding:8px 10px;border:1px solid #d9d9d9;">(no devices assigned)</td></tr>`;

  return `
<div style="font-family:'Lexend Deca',Calibri,Arial,sans-serif;font-size:14px;color:#1f1f1f;line-height:1.5;">
  <p style="margin:0 0 12px;">Hi ${escapeHtml(firstNameOf(employee.name))},</p>
  <p style="margin:0 0 12px;">IT confirms that the equipment have been handed over as per the information below:</p>
  <table style="border-collapse:collapse;width:100%;margin:0 0 14px;">
    <thead>
      <tr style="background:#4472C4;color:#ffffff;">
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Label</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Type</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Description</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Serial Number</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Location</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Status</th>
      </tr>
    </thead>
    <tbody>${rows}
    </tbody>
  </table>
  <p style="margin:0 0 16px;">Please review the information above and let us know if any corrections are required.</p>
  <p style="margin:0 0 10px;color:#2E75B6;font-weight:bold;">Thanks and Best Regards,</p>
  <table style="border-collapse:collapse;">
    <tr>
      ${
        ORG_LOGO_DATA_URI
          ? `<td style="vertical-align:middle;padding-right:16px;">
        <img src="${ORG_LOGO_DATA_URI}" alt="${escapeHtml(ORG_NAME)}" width="100" style="display:block;" />
      </td>`
          : ''
      }
      <td style="${ORG_LOGO_DATA_URI ? 'padding-left:16px;' : ''}vertical-align:middle;line-height:1.6;">
        <b style="color:#2E75B6;">${escapeHtml(SENDER.name)} | ${escapeHtml(SENDER.title)}</b><br/>
        ${SENDER.address ? `<b>A:</b> ${escapeHtml(SENDER.address)}<br/>` : ''}
        ${SENDER.mobile ? `<b>M:</b> ${escapeHtml(SENDER.mobile)}<br/>` : ''}
        <b>E:</b> <a href="mailto:${SENDER.email}" style="color:#2E75B6;">${SENDER.email}</a>${SENDER.web ? '<br/>' : ''}
        ${SENDER.web ? `<b>W:</b> <a href="https://${SENDER.web}" style="color:#2E75B6;">${SENDER.web}</a>` : ''}
      </td>
    </tr>
  </table>
</div>`;
}

function buildRetrievalEmailHtml(employee, items) {
  const today = new Date().toLocaleDateString('en-GB');
  const rows = items.length
    ? items
        .map(
          (a) => `
      <tr>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.label)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.device_name)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.description)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${escapeHtml(a.serial_number)}</td>
        <td style="padding:8px 10px;border:1px solid #d9d9d9;">${today}</td>
      </tr>`
        )
        .join('')
    : `
      <tr><td colspan="5" style="padding:8px 10px;border:1px solid #d9d9d9;">(no devices selected)</td></tr>`;

  return `
<div style="font-family:'Lexend Deca',Calibri,Arial,sans-serif;font-size:14px;color:#1f1f1f;line-height:1.5;">
  <p style="margin:0 0 12px;">Hi ${escapeHtml(firstNameOf(employee.name))},</p>
  <p style="margin:0 0 12px;">IT confirms that the equipment below has been retrieved.</p>
  <table style="border-collapse:collapse;width:100%;margin:0 0 14px;">
    <thead>
      <tr style="background:#4472C4;color:#ffffff;">
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Label</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Type</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Description</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Serial Number</th>
        <th style="padding:8px 10px;border:1px solid #2f5597;text-align:left;">Retrieved Date</th>
      </tr>
    </thead>
    <tbody>${rows}
    </tbody>
  </table>
  <p style="margin:0 0 16px;">Thank you for returning the equipment. Please let us know if any of the information above is incorrect.</p>
  <p style="margin:0 0 10px;color:#2E75B6;font-weight:bold;">Thanks and Best Regards,</p>
  <table style="border-collapse:collapse;">
    <tr>
      ${
        ORG_LOGO_DATA_URI
          ? `<td style="vertical-align:middle;padding-right:16px;">
        <img src="${ORG_LOGO_DATA_URI}" alt="${escapeHtml(ORG_NAME)}" width="100" style="display:block;" />
      </td>`
          : ''
      }
      <td style="${ORG_LOGO_DATA_URI ? 'padding-left:16px;' : ''}vertical-align:middle;line-height:1.6;">
        <b style="color:#2E75B6;">${escapeHtml(SENDER.name)} | ${escapeHtml(SENDER.title)}</b><br/>
        ${SENDER.address ? `<b>A:</b> ${escapeHtml(SENDER.address)}<br/>` : ''}
        ${SENDER.mobile ? `<b>M:</b> ${escapeHtml(SENDER.mobile)}<br/>` : ''}
        <b>E:</b> <a href="mailto:${SENDER.email}" style="color:#2E75B6;">${SENDER.email}</a>${SENDER.web ? '<br/>' : ''}
        ${SENDER.web ? `<b>W:</b> <a href="https://${SENDER.web}" style="color:#2E75B6;">${SENDER.web}</a>` : ''}
      </td>
    </tr>
  </table>
</div>`;
}

export default function EmployeeLookup() {
  const { isAdmin } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendingRetrieval, setSendingRetrieval] = useState(false);
  const [selectedRetrievedKeys, setSelectedRetrievedKeys] = useState([]);
  const [handoverTo, setHandoverTo] = useState('');
  const [retrievalTo, setRetrievalTo] = useState('');
  const [assetColumns, setAssetColumns] = useState(INITIAL_ASSET_COLUMNS);

  useEffect(() => {
    client.get('/employees').then((res) => setEmployees(res.data));
  }, []);

  useEffect(() => {
    if (!selected) {
      setResult(null);
      return;
    }
    setLoading(true);
    client
      .get(`/employees/${selected}/assets`)
      .then((res) => {
        setResult(res.data);
        setHandoverTo(res.data.employee.account || '');
        setRetrievalTo(res.data.employee.account || '');
      })
      .finally(() => setLoading(false));
  }, [selected]);

  // Retrieval confirmation covers exactly what's shown in "Assigned Assets"
  // above — the devices currently with this employee — pre-selected, so the
  // admin can send it as-is when retrieving them (e.g. on resignation).
  const retrievableAssets = result?.assets || [];

  useEffect(() => {
    setSelectedRetrievedKeys(retrievableAssets.map((a) => a.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const selectedRetrievedAssets = retrievableAssets.filter((a) => selectedRetrievedKeys.includes(a.id));

  const handleAssetResize = (index) => (_, { size }) => {
    setAssetColumns((cols) => {
      const next = [...cols];
      next[index] = { ...next[index], width: size.width };
      return next;
    });
  };

  const resizableAssetColumns = assetColumns.map((col, index) => ({
    ...col,
    onHeaderCell: (column) => ({
      width: column.width,
      onResize: handleAssetResize(index),
    }),
  }));

  const handleSend = async () => {
    if (!result) return;
    if (!handoverTo.trim()) {
      message.error('Enter at least one recipient email');
      return;
    }
    setSending(true);
    try {
      await client.post('/mail/send', {
        to: handoverTo,
        subject: EMAIL_SUBJECT,
        html: buildEmailHtml(result.employee, result.assets),
      });
      message.success(`Sent to ${handoverTo}`);
    } catch (err) {
      message.error(err.response?.data?.error || 'Could not send email');
    } finally {
      setSending(false);
    }
  };

  const handleSendRetrieval = async () => {
    if (!result) return;
    if (!retrievalTo.trim()) {
      message.error('Enter at least one recipient email');
      return;
    }
    if (!selectedRetrievedAssets.length) {
      message.error('Select at least one retrieved device');
      return;
    }
    setSendingRetrieval(true);
    try {
      await client.post('/mail/send', {
        to: retrievalTo,
        subject: RETRIEVAL_EMAIL_SUBJECT,
        html: buildRetrievalEmailHtml(result.employee, selectedRetrievedAssets),
      });
      message.success(`Sent to ${retrievalTo}`);
    } catch (err) {
      message.error(err.response?.data?.error || 'Could not send email');
    } finally {
      setSendingRetrieval(false);
    }
  };

  return (
    <div>
      <div className="panel">
        <h3>Select Employee</h3>
        <Select
          showSearch
          placeholder="Search by name or account..."
          style={{ width: 'min(340px, 100%)' }}
          size="large"
          optionFilterProp="label"
          options={employees.map((e) => ({ value: e.id, label: `${e.name} (${e.account || '-'})` }))}
          onChange={setSelected}
          allowClear
        />
      </div>

      {loading && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <Spin />
        </div>
      )}

      {result && (
        <>
          <div className="panel">
            <h3>Employee Information</h3>
            <Descriptions column={{ xs: 1, sm: 1, md: 2 }} size="small">
              <Descriptions.Item label="Name">{result.employee.name}</Descriptions.Item>
              <Descriptions.Item label="Account">{result.employee.account}</Descriptions.Item>
              <Descriptions.Item label="Job Title">{result.employee.job_title}</Descriptions.Item>
              <Descriptions.Item label="Business Unit">{result.employee.business_unit}</Descriptions.Item>
              <Descriptions.Item label="Project">{result.employee.project}</Descriptions.Item>
              <Descriptions.Item label="Location">{result.employee.location}</Descriptions.Item>
              <Descriptions.Item label="Line Manager">{result.employee.line_manager}</Descriptions.Item>
              <Descriptions.Item label="Status">{result.employee.status}</Descriptions.Item>
            </Descriptions>
          </div>

          <div className="panel">
            <h3>Assigned Assets ({result.assets.length})</h3>
            <Table
              rowKey="id"
              size="small"
              dataSource={result.assets}
              pagination={false}
              tableLayout="fixed"
              columns={resizableAssetColumns}
              components={{ header: { cell: ResizableTitle } }}
            />
          </div>

          <div className="panel">
            <h3>
              <HistoryOutlined /> Assignment History ({result.history.length})
            </h3>
            <Table
              rowKey="id"
              size="small"
              dataSource={result.history}
              pagination={false}
              locale={{ emptyText: 'No assignment history yet' }}
              columns={[
                { title: 'Type', dataIndex: 'device_name', width: 110 },
                { title: 'Label', dataIndex: 'label', width: 110 },
                { title: 'Description', dataIndex: 'description', ellipsis: true },
                {
                  title: 'Assigned At',
                  dataIndex: 'assigned_at',
                  width: 160,
                  render: (v) => (v ? new Date(v).toLocaleString('en-GB') : ''),
                },
                {
                  title: 'Unassigned At',
                  dataIndex: 'unassigned_at',
                  width: 160,
                  render: (v) => (v ? new Date(v).toLocaleString('en-GB') : <Tag color="#1baf7a">Current</Tag>),
                },
              ]}
            />
          </div>

          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Handover Confirmation Email</h3>
              {isAdmin && (
                <Button size="small" type="primary" icon={<SendOutlined />} loading={sending} onClick={handleSend}>
                  Send
                </Button>
              )}
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <b>To:</b>
                <Input
                  size="small"
                  style={{ width: 'min(420px, 100%)' }}
                  placeholder="work@company.com, personal@gmail.com"
                  value={handoverTo}
                  onChange={(e) => setHandoverTo(e.target.value)}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <b>From:</b> {SENDER.email}
              </div>
              <div>
                <b>Subject:</b> {EMAIL_SUBJECT}
              </div>
            </div>
            <div
              style={{
                background: '#fff',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '18px 20px',
              }}
              dangerouslySetInnerHTML={{ __html: buildEmailHtml(result.employee, result.assets) }}
            />
          </div>

          {retrievableAssets.length > 0 && (
            <div className="panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <h3 style={{ margin: 0 }}>Retrieval Confirmation Email</h3>
                {isAdmin && (
                  <Button
                    size="small"
                    type="primary"
                    icon={<SendOutlined />}
                    loading={sendingRetrieval}
                    disabled={!selectedRetrievedAssets.length}
                    onClick={handleSendRetrieval}
                  >
                    Send
                  </Button>
                )}
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <b>To:</b>
                  <Input
                    size="small"
                    style={{ width: 'min(420px, 100%)' }}
                    placeholder="work@company.com, personal@gmail.com"
                    value={retrievalTo}
                    onChange={(e) => setRetrievalTo(e.target.value)}
                    disabled={!isAdmin}
                  />
                </div>
                <div>
                  <b>From:</b> {SENDER.email}
                </div>
                <div>
                  <b>Subject:</b> {RETRIEVAL_EMAIL_SUBJECT}
                </div>
              </div>
              <Table
                rowKey="id"
                size="small"
                dataSource={retrievableAssets}
                pagination={false}
                tableLayout="fixed"
                style={{ marginBottom: 14 }}
                rowSelection={{
                  selectedRowKeys: selectedRetrievedKeys,
                  onChange: setSelectedRetrievedKeys,
                }}
                columns={[
                  { title: 'Type', dataIndex: 'device_name', width: 110 },
                  { title: 'Label', dataIndex: 'label', width: 110 },
                  { title: 'Description', dataIndex: 'description', ellipsis: true },
                  { title: 'Serial Number', dataIndex: 'serial_number', width: 160 },
                  {
                    title: 'Status',
                    dataIndex: 'condition',
                    width: 100,
                    render: (v) => (v ? <Tag color={STATUS_COLORS[v] || 'default'}>{v}</Tag> : ''),
                  },
                ]}
              />
              <div
                style={{
                  background: '#fff',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '18px 20px',
                }}
                dangerouslySetInnerHTML={{
                  __html: buildRetrievalEmailHtml(result.employee, selectedRetrievedAssets),
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
