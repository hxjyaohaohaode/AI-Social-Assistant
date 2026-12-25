import React from 'react';
import { Alert, Row } from 'antd';
import { LinkOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import CollectionReferenceDrawer from './components/CollectionReferenceDrawer';
import { useImageStudio } from './components/image/useImageStudio';
import ImageFormPanel from './components/image/ImageFormPanel';
import ImageResultPanel from './components/image/ImageResultPanel';

/**
 * 图片生成主页面。
 *
 * 架构说明：
 * - 状态与逻辑聚合到 useImageStudio Hook
 * - 左栏表单抽离到 ImageFormPanel
 * - 右栏结果抽离到 ImageResultPanel
 * - 主文件聚焦：页面骨架 + API 密钥提示 + 布局组合
 *
 * 四种生成模式（Task 12）：
 * 1. fixed-character：选 1 个人物素材 → 图生图（参考图为人物 URL）
 * 2. fixed-scene：选 1 个场景素材 → 图生图（参考图为场景 URL）
 * 3. character-scene-mix：选多人物 + 多场景 → 批量 N×M 图生图
 * 4. random：纯文生图，无参考图
 */
const ImageStudio: React.FC = () => {
  const navigate = useNavigate();
  const studio = useImageStudio();

  return (
    <div className="page-container">
      <Alert
        message="使用图片生成功能前请先配置 API 密钥"
        description={
          <span>
            前往{' '}
            <a onClick={() => navigate('/settings/api-keys')} style={{ cursor: 'pointer', fontWeight: 500 }}>
              系统设置 → API密钥 <LinkOutlined />
            </a>{' '}
            添加即梦 (Jimeng)、可灵 (Kling) 或通义万相 API Key 后即可使用。
          </span>
        }
        type="warning"
        showIcon
        closable
        style={{ marginBottom: 16 }}
      />
      <Row gutter={[16, 16]}>
        <ImageFormPanel
          prompt={studio.prompt}
          setPrompt={studio.setPrompt}
          negativePrompt={studio.negativePrompt}
          setNegativePrompt={studio.setNegativePrompt}
          generationMode={studio.generationMode}
          setGenerationMode={studio.setGenerationMode}
          style={studio.style}
          setStyle={studio.setStyle}
          aspectRatio={studio.aspectRatio}
          setAspectRatio={studio.setAspectRatio}
          count={studio.count}
          setCount={studio.setCount}
          seed={studio.seed}
          setSeed={studio.setSeed}
          imageFidelity={studio.imageFidelity}
          setImageFidelity={studio.setImageFidelity}
          optimizePrompt={studio.optimizePrompt}
          setOptimizePrompt={studio.setOptimizePrompt}
          autoSaveToAssets={studio.autoSaveToAssets}
          handleAutoSaveChange={studio.handleAutoSaveChange}
          selectedCharacterIds={studio.selectedCharacterIds}
          setSelectedCharacterIds={studio.setSelectedCharacterIds}
          selectedCharacters={studio.selectedCharacters}
          setSelectedCharacters={studio.setSelectedCharacters}
          selectedSceneIds={studio.selectedSceneIds}
          setSelectedSceneIds={studio.setSelectedSceneIds}
          selectedScenes={studio.selectedScenes}
          setSelectedScenes={studio.setSelectedScenes}
          isMixMode={studio.isMixMode}
          isRandomMode={studio.isRandomMode}
          needCharacter={studio.needCharacter}
          needScene={studio.needScene}
          loading={studio.loading}
          batchRunning={studio.batchRunning}
          activeTask={studio.activeTask}
          generateDisabled={studio.generateDisabled}
          onOpenCollectionDrawer={() => studio.setCollectionDrawerOpen(true)}
          onGenerate={studio.handleGenerate}
          onCancelBatch={studio.cancelBatch}
        />
        <ImageResultPanel
          activeTask={studio.activeTask}
          batchProgress={studio.batchProgress}
          batchRunning={studio.batchRunning}
          completedImages={studio.completedImages}
          autoSaveToAssets={studio.autoSaveToAssets}
          prompt={studio.prompt}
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

export default ImageStudio;
