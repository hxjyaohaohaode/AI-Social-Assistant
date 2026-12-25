import React from 'react';
import { Alert, Row } from 'antd';
import { LinkOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import CollectionReferenceDrawer from './components/CollectionReferenceDrawer';
import { useVideoStudio } from './components/video/useVideoStudio';
import VideoFormPanel from './components/video-studio/VideoFormPanel';
import VideoResultPanel from './components/video-studio/VideoResultPanel';

/**
 * 视频生成主页面。
 *
 * 架构说明：
 * - 状态与逻辑聚合到 useVideoStudio Hook
 * - 左栏表单抽离到 VideoFormPanel
 * - 右栏结果抽离到 VideoResultPanel
 * - 主文件聚焦：页面骨架 + API 密钥提示 + 布局组合
 *
 * Task 13 实现要点：
 * - 短视频（≤15s）：单次生成 + 直接预览
 * - 长视频（>15s）：自动分段（每段≤10s）+ 分段进度展示
 * - 逐段预览：LongVideoSegmentCard 展示每段，每段独立预览
 * - 单独重生成：调用 continueLongVideo 接口，传入 segmentIndex
 * - 视频参数：分辨率/帧率/比例/字幕样式/BGM/转场/片头片尾
 */
const VideoStudio: React.FC = () => {
  const navigate = useNavigate();
  const studio = useVideoStudio();
   
  return (
    <div className="page-container">
      <Alert
        message="使用视频生成功能前请先配置 API 密钥"
        description={
          <span>
            前往{' '}
            <a onClick={() => navigate('/settings/api-keys')} style={{ cursor: 'pointer', fontWeight: 500 }}>
              系统设置 → API密钥 <LinkOutlined />
            </a>{' '}
            添加可灵 (Kling) API Key 后即可使用视频生成。添加 MiMo Key 可启用提示词智能优化。
          </span>
        }
        type="warning"
        showIcon
        closable
        style={{ marginBottom: 16 }}
      />
      <Row gutter={[16, 16]}>
        <VideoFormPanel
          prompt={studio.prompt}
          setPrompt={studio.setPrompt}
          negativePrompt={studio.negativePrompt}
          setNegativePrompt={studio.setNegativePrompt}
          generationMode={studio.generationMode}
          setGenerationMode={studio.setGenerationMode}
          duration={studio.duration}
          setDuration={studio.setDuration}
          mode={studio.mode}
          setMode={studio.setMode}
          aspectRatio={studio.aspectRatio}
          setAspectRatio={studio.setAspectRatio}
          sound={studio.sound}
          setSound={studio.setSound}
          optimizePrompt={studio.optimizePrompt}
          setOptimizePrompt={studio.setOptimizePrompt}
          autoSaveToAssets={studio.autoSaveToAssets}
          handleAutoSaveChange={studio.handleAutoSaveChange}
          imageUrl={studio.imageUrl}
          setImageUrl={studio.setImageUrl}
          imageTailUrl={studio.imageTailUrl}
          setImageTailUrl={studio.setImageTailUrl}
          videoUrl={studio.videoUrl}
          setVideoUrl={studio.setVideoUrl}
          videoReferType={studio.videoReferType}
          setVideoReferType={studio.setVideoReferType}
          showAdvanced={studio.showAdvanced}
          setShowAdvanced={studio.setShowAdvanced}
          advancedSettings={studio.advancedSettings}
          setAdvancedSettings={studio.setAdvancedSettings}
          isLongVideo={studio.isLongVideo}
          totalSegments={studio.totalSegments}
          loading={studio.loading}
          activeTask={studio.activeTask}
          createTrackedBlobUrl={studio.createTrackedBlobUrl}
          revokeTrackedBlobUrl={studio.revokeTrackedBlobUrl}
          onOpenCollectionDrawer={() => studio.setCollectionDrawerOpen(true)}
          onGenerate={studio.handleGenerate}
        />
        <VideoResultPanel
          activeTask={studio.activeTask}
          longVideoProgress={studio.longVideoProgress}
          isLongVideo={studio.isLongVideo}
          segments={studio.segments}
          completedVideos={studio.completedVideos}
          regeneratingSegmentIndex={studio.regeneratingSegmentIndex}
          autoSaveToAssets={studio.autoSaveToAssets}
          onRegenerateSegment={studio.regenerateSegment}
        />
      </Row>

      <CollectionReferenceDrawer
        open={studio.collectionDrawerOpen}
        onClose={() => studio.setCollectionDrawerOpen(false)}
        onSelect={studio.handleCollectionSelect}
      />
    </div>
  );
};

export default VideoStudio;
