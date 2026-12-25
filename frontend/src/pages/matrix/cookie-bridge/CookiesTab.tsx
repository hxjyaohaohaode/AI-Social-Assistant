/**
 * Tab 2: Cookie 会话管理 — Cookie 记录列表 + 扫码登录 + 状态刷新 + 注销/删除。
 *
 * 扫码登录受 capabilities gating（qr_login 能力未开放时禁用入口并展示降级提示）。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Input, Select, Space, Table, Tooltip } from 'antd';
import { QrcodeOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { isCapabilityDisabled, usePythonBridgeCapability } from '@/hooks/useCapabilities';
import { unavailableText } from '@/services/capabilities';
import { cookieApi, type CookiePlatform, type CookieRecord, type CookieStatus } from '@/services/cookie-bridge';
import type { ApiResponse } from '@/types/api';
import { COOKIE_STATUS_LABEL, PLATFORM_LABEL } from './constants';
import CookieDetailModal from './components/CookieDetailModal';
import CookieLoginModal from './components/CookieLoginModal';
import { buildCookieColumns } from './components/cookieColumns';

const CookiesTab: React.FC = () => {
  const { message } = App.useApp();

  const [data, setData] = useState<CookieRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [platformFilter, setPlatformFilter] = useState<CookiePlatform | undefined>();
  const [statusFilter, setStatusFilter] = useState<CookieStatus | undefined>();

  // 扫码登录弹窗
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  // Task 2.1: 扫码登录能力声明（Python 子系统 _call_platform_login 未实现，返回 None）
  const qrLoginCapability = usePythonBridgeCapability('qr_login');
  const qrLoginDisabled = isCapabilityDisabled(qrLoginCapability);
  const qrLoginDisabledReason = unavailableText(qrLoginCapability);

  // Cookie 详情弹窗
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailCookie, setDetailCookie] = useState<CookieRecord | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cookieApi.listCookies({
        page,
        pageSize,
        keyword: keyword || undefined,
        platform: platformFilter,
        status: statusFilter,
      });
      const payload = (res as ApiResponse<{ items: CookieRecord[]; total: number }>).data;
      setData(payload.items);
      setTotal(payload.total);
    } catch (err) {
      message.error('查询 Cookie 列表失败');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, keyword, platformFilter, statusFilter, message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleDelete = async (id: string) => {
    try {
      await cookieApi.deleteCookie(id);
      message.success('Cookie 记录已删除');
      fetchData();
    } catch (err) {
      message.error('删除失败');
    }
  };

  const handleLogout = async (id: string) => {
    try {
      await cookieApi.logoutCookie(id);
      message.success('Cookie 已注销');
      fetchData();
    } catch (err) {
      message.error('注销失败');
    }
  };

  const handleRefresh = async (id: string) => {
    try {
      const res = await cookieApi.refreshCookie(id);
      const result = (res as ApiResponse<{ status: CookieStatus; success: boolean }>).data;
      if (result.success) {
        message.success(`Cookie 状态: ${COOKIE_STATUS_LABEL[result.status] || result.status}`);
      } else {
        message.warning('Cookie 状态异常');
      }
      fetchData();
    } catch (err) {
      message.error('刷新失败');
    }
  };

  const columns = buildCookieColumns({
    onShowDetail: (record) => {
      setDetailCookie(record);
      setDetailModalOpen(true);
    },
    onRefresh: handleRefresh,
    onLogout: handleLogout,
    onDelete: handleDelete,
  });

  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Input
          placeholder="搜索账号名..."
          prefix={React.createElement(SearchOutlined)}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onPressEnter={() => {
            setPage(1);
            fetchData();
          }}
          style={{ width: 220 }}
          allowClear
        />
        <Select
          placeholder="平台筛选"
          allowClear
          value={platformFilter}
          onChange={(v) => {
            setPlatformFilter(v);
            setPage(1);
          }}
          style={{ minWidth: 120 }}
          options={(Object.keys(PLATFORM_LABEL) as CookiePlatform[]).map((p) => ({
            label: PLATFORM_LABEL[p],
            value: p,
          }))}
        />
        <Select
          placeholder="状态筛选"
          allowClear
          value={statusFilter}
          onChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          style={{ minWidth: 120 }}
          options={(Object.keys(COOKIE_STATUS_LABEL) as CookieStatus[]).map((s) => ({
            label: COOKIE_STATUS_LABEL[s],
            value: s,
          }))}
        />
        <Button
          icon={React.createElement(ReloadOutlined)}
          onClick={fetchData}
          loading={loading}
        >
          刷新
        </Button>
        <Tooltip title={qrLoginDisabled ? qrLoginDisabledReason : undefined}>
          <Button
            type="primary"
            icon={React.createElement(QrcodeOutlined)}
            onClick={() => setLoginModalOpen(true)}
            disabled={qrLoginDisabled}
          >
            扫码登录
          </Button>
        </Tooltip>
      </Space>

      {qrLoginDisabled && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={qrLoginDisabledReason ?? '该能力暂未开放'}
          description="扫码登录通道暂未接入，请通过账号矩阵的 Cookie 绑定功能手动导入登录后的 Cookie 数据。"
        />
      )}

      <Table
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={loading}
        size="middle"
        scroll={{ x: 1200 }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 条`,
          onChange: (p, ps) => {
            setPage(p);
            setPageSize(ps);
          },
        }}
      />

      {/* 扫码登录 Modal */}
      <CookieLoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onSuccess={fetchData}
      />

      {/* Cookie 详情 Modal */}
      <CookieDetailModal
        open={detailModalOpen}
        cookie={detailCookie}
        onClose={() => {
          setDetailModalOpen(false);
          setDetailCookie(null);
        }}
      />
    </div>
  );
};

export default CookiesTab;