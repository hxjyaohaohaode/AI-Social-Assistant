import React, { useState, useCallback } from 'react';
import {
  Card, Row, Col, Button, Select, Slider, Upload, Spin, Modal, Progress, Empty, App,
} from 'antd';
import { InboxOutlined, PlayCircleOutlined, ScissorOutlined } from '@ant-design/icons';
import { createMixcutTask, getMixcutTask } from '@/services/topic-planner';
import { uploadAsset } from '@/services/assets';
import { usePolling } from '@/hooks/usePolling';
import type { MixcutTask, MixcutVideoResult } from '@/types/mixcut';
import TypeWriter from '@/components/TypeWriter';

const { Dragger } = Upload;

const platformOptions = [
  { value: 'douyin', label: '抖音' },
  { value: 'xiaohongshu', label: '小红书' },
  { value: 'wechat_channel', label: '视频号' },
];

const styleOptions = [
  { value: 'fast_paced', label: '快节奏' },
  { value: 'storytelling', label: '叙事风' },
  { value: 'trending', label: '热门风' },
  { value: 'professional', label: '专业风' },
  { value: 'emotional', label: '情感风' },
];

const MixcutPage: React.FC = () => {
  const { message } = App.useApp();

  const [assetIds, setAssetIds] = useState<string[]>([]);
  const [platform, setPlatform] = useState('douyin');
  const [style, setStyle] = useState('fast_paced');
  const [count, setCount] = useState(5);
  const [durationRange, setDurationRange] = useState<[number, number]>([15, 60]);
  const [creating, setCreating] = useState(false);
  const [currentTask, setCurrentTask] = useState<MixcutTask | null>(null);
  const [results, setResults] = useState<MixcutVideoResult[]>([]);
  const [previewVideo, setPreviewVideo] = useState<string | null>(null);

  const handleUpload = async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    try {
      const result = await uploadAsset(formData);
      setAssetIds((prev) => [...prev, result.data.id]);
      message.success(`${file.name} 上传成功`);
    } catch {
      message.error(`${file.name} 上传失败`);
    }
    return false;
  };

  const pollTask = useCallback(async () => {
    if (!currentTask || currentTask.status === 'completed' || currentTask.status === 'failed') return;
    try {
      const result = await getMixcutTask(currentTask.id);
      const task = result.data;
      setCurrentTask(task);
      if (task.status === 'completed') {
        setResults(Array.isArray(task.result?.videos) ? task.result.videos : []);
        message.success('混剪任务完成');
      } else if (task.status === 'failed') {
        message.error('混剪任务失败');
      }
    } catch {
      message.error('查询任务状态失败');
    }
  }, [currentTask]);

  const isPollingEnabled = !!currentTask && (currentTask.status === 'queued' || currentTask.status === 'processing');

  usePolling(pollTask, { interval: 3000, enabled: isPollingEnabled });

  const handleCreate = async () => {
    if (assetIds.length === 0) {
      message.warning('请先上传素材');
      return;
    }
    setCreating(true);
    try {
      const result = await createMixcutTask({
        assetIds,
        platform,
        style,
        count,
        durationMin: durationRange[0],
        durationMax: durationRange[1],
      });
      const task = result.data;
      setCurrentTask(task);
      setResults([]);
      message.success('混剪任务已创建');
    } catch {
      message.error('创建混剪任务失败');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page-container">
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={10}>
          <Card title={<TypeWriter text="素材上传" speed={50} />} style={{ marginBottom: 16 }}>
            <Dragger
              multiple
              accept="video/*,image/*"
              beforeUpload={(file) => { handleUpload(file as unknown as File); return false; }}
              showUploadList={false}
            >
              <p className="ant-upload-drag-icon"><InboxOutlined /></p>
              <p className="ant-upload-text">拖拽视频/图片到此处上传</p>
              <p className="ant-upload-hint">支持 mp4, mov, jpg, png 格式</p>
            </Dragger>
            {assetIds.length > 0 && (
              <div style={{ marginTop: 8, color: 'var(--text-secondary)' }}>已上传 {assetIds.length} 个素材</div>
            )}
          </Card>

          <Card title={<TypeWriter text="参数配置" speed={50} delay={200} />}>
            <div style={{ marginBottom: 16 }}>
              <span style={{ display: 'block', marginBottom: 4, color: 'var(--text-color)' }}>目标平台</span>
              <Select value={platform} onChange={setPlatform} options={platformOptions} style={{ width: '100%' }} />
            </div>
            <div style={{ marginBottom: 16 }}>
              <span style={{ display: 'block', marginBottom: 4, color: 'var(--text-color)' }}>视频风格</span>
              <Select value={style} onChange={setStyle} options={styleOptions} style={{ width: '100%' }} />
            </div>
            <div style={{ marginBottom: 16 }}>
              <span style={{ display: 'block', marginBottom: 4, color: 'var(--text-color)' }}>生成数量：{count}</span>
              <Slider min={1} max={20} value={count} onChange={setCount} />
            </div>
            <div style={{ marginBottom: 16 }}>
              <span style={{ display: 'block', marginBottom: 4, color: 'var(--text-color)' }}>时长范围（秒）：{durationRange[0]}s - {durationRange[1]}s</span>
              <Slider range min={5} max={300} value={durationRange} onChange={(val) => setDurationRange(val as [number, number])} />
            </div>
            <Button
              type="primary"
              block
              size="large"
              icon={<ScissorOutlined />}
              loading={creating}
              onClick={handleCreate}
              disabled={assetIds.length === 0}
            >
              {creating ? '创建中...' : '开始混剪'}
            </Button>
          </Card>
        </Col>

        <Col xs={24} lg={14}>
          <Card title={<TypeWriter text="混剪结果" speed={50} delay={400} />}>
            {currentTask && (currentTask.status === 'queued' || currentTask.status === 'processing') && (
              <div style={{ textAlign: 'center', padding: 40 }}>
                <Spin size="large" />
                <Progress percent={currentTask.progress} style={{ marginTop: 16, maxWidth: 400, margin: '16px auto 0' }} />
                <div style={{ marginTop: 8, color: 'var(--text-secondary)' }}>AI正在混剪中，请稍候...</div>
              </div>
            )}
            {currentTask?.status === 'failed' && (
              <div style={{ textAlign: 'center', padding: 40 }}>
                <Empty description="混剪任务失败，请重试" />
              </div>
            )}
            {!currentTask && results.length === 0 && (
              <div className="empty-state-text" style={{ textAlign: 'center', padding: 60 }}>
                上传素材并配置参数后开始混剪
              </div>
            )}
            {results.length > 0 && (
              <Row gutter={[12, 12]}>
                {results.map((item) => (
                  <Col xs={12} sm={8} md={6} key={item.id}>
                    <Card
                      hoverable
                      cover={
                        <div
                          style={{
                            position: 'relative',
                            paddingTop: '133%',
                            background: 'var(--card-bg)',
                            overflow: 'hidden',
                          }}
                        >
                          <video
                            src={item.videoUrl}
                            poster={item.coverUrl}
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                            }}
                          />
                          <PlayCircleOutlined
                            style={{
                              position: 'absolute',
                              top: '50%',
                              left: '50%',
                              transform: 'translate(-50%, -50%)',
                              fontSize: 32,
                              color: '#FAF9F7',
                              opacity: 0.8,
                              cursor: 'pointer',
                            }}
                            onClick={() => setPreviewVideo(item.videoUrl)}
                          />
                        </div>
                      }
                    >
                      <Card.Meta description={`${item.duration}s · ${item.resolution}`} />
                    </Card>
                  </Col>
                ))}
              </Row>
            )}
          </Card>
        </Col>
      </Row>

      <Modal
        open={!!previewVideo}
        footer={null}
        onCancel={() => setPreviewVideo(null)}
        width={640}
        destroyOnHidden
      >
        {previewVideo && (
          <video src={previewVideo} controls autoPlay style={{ width: '100%' }} />
        )}
      </Modal>
    </div>
  );
};

export default MixcutPage;
