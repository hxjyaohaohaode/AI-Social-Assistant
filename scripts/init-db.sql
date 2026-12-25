CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR UNIQUE NOT NULL,
    email VARCHAR UNIQUE NOT NULL,
    password_hash VARCHAR NOT NULL,
    display_name VARCHAR,
    avatar_url TEXT,
    department VARCHAR,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR UNIQUE NOT NULL,
    description TEXT,
    permissions JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE user_roles (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    role_id UUID REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    file_name VARCHAR NOT NULL,
    file_type VARCHAR NOT NULL,
    mime_type VARCHAR,
    file_size BIGINT,
    storage_path VARCHAR NOT NULL,
    url TEXT,
    thumbnail_url TEXT,
    tags TEXT[],
    category VARCHAR,
    width INT,
    height INT,
    duration INT,
    source VARCHAR,
    source_task_id UUID,
    uploaded_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE contents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR NOT NULL,
    body TEXT,
    content_type VARCHAR CHECK (content_type IN ('article', 'video', 'image', 'mixed')),
    status VARCHAR CHECK (status IN ('draft', 'pending_review', 'published', 'archived')) DEFAULT 'draft',
    platform VARCHAR,
    hashtags TEXT[],
    cover_text VARCHAR,
    metadata JSONB DEFAULT '{}',
    created_by UUID REFERENCES users(id),
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE content_versions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    content_id UUID REFERENCES contents(id) ON DELETE CASCADE,
    version_number INT NOT NULL,
    title VARCHAR,
    body TEXT,
    hashtags TEXT[],
    cover_text VARCHAR,
    change_summary TEXT,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (content_id, version_number)
);

CREATE TABLE content_assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    content_id UUID REFERENCES contents(id) ON DELETE CASCADE,
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    position INT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE content_stats (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    content_id UUID REFERENCES contents(id) ON DELETE CASCADE UNIQUE,
    views INT DEFAULT 0,
    likes INT DEFAULT 0,
    comments INT DEFAULT 0,
    shares INT DEFAULT 0,
    engagement_rate DECIMAL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE content_reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    content_id UUID REFERENCES contents(id) ON DELETE CASCADE,
    review_type VARCHAR CHECK (review_type IN ('auto', 'manual')),
    platform VARCHAR,
    check_result JSONB NOT NULL,
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE account_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR NOT NULL,
    description TEXT,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE platform_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform VARCHAR CHECK (platform IN ('douyin', 'xiaohongshu', 'wechat_channel')),
    platform_user_id VARCHAR,
    platform_username VARCHAR,
    display_name VARCHAR,
    avatar_url TEXT,
    access_token TEXT,
    refresh_token TEXT,
    token_expires_at TIMESTAMPTZ,
    cookie_data TEXT,
    account_status VARCHAR CHECK (account_status IN ('active', 'expired', 'disabled', 'banned')) DEFAULT 'active',
    health_score INT DEFAULT 100,
    follower_count INT,
    proxy_config JSONB,
    metadata JSONB DEFAULT '{}',
    group_id UUID REFERENCES account_groups(id),
    last_sync_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE account_operation_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    account_id UUID REFERENCES platform_accounts(id) ON DELETE CASCADE,
    operation_type VARCHAR NOT NULL,
    operation_detail JSONB,
    ip_address VARCHAR,
    user_agent VARCHAR,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE collection_tasks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR NOT NULL,
    platform VARCHAR CHECK (platform IN ('douyin', 'xiaohongshu', 'wechat_channel')),
    task_type VARCHAR CHECK (task_type IN ('keyword', 'account', 'topic', 'hot_search')),
    config JSONB NOT NULL,
    coze_workflow_id VARCHAR,
    schedule_cron VARCHAR,
    is_enabled BOOLEAN DEFAULT true,
    last_run_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE collected_contents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    task_id UUID REFERENCES collection_tasks(id) ON DELETE CASCADE,
    platform VARCHAR NOT NULL,
    platform_content_id VARCHAR NOT NULL,
    author_id VARCHAR,
    author_name VARCHAR,
    author_avatar TEXT,
    title TEXT,
    description TEXT,
    cover_url TEXT,
    media_urls TEXT[],
    media_type VARCHAR CHECK (media_type IN ('image', 'video', 'mixed')),
    duration INT,
    metrics JSONB NOT NULL DEFAULT '{}',
    tags TEXT[],
    topics TEXT[],
    publish_time TIMESTAMPTZ,
    collected_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (platform, platform_content_id)
);

CREATE TABLE sentiment_results (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    collected_content_id UUID REFERENCES collected_contents(id) ON DELETE CASCADE,
    overall_sentiment VARCHAR CHECK (overall_sentiment IN ('positive', 'negative', 'neutral', 'mixed')),
    confidence DECIMAL(3, 2),
    keywords TEXT[],
    summary TEXT,
    positive_ratio DECIMAL(4, 3),
    negative_ratio DECIMAL(4, 3),
    analyzed_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE viral_content_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    collected_content_id UUID REFERENCES collected_contents(id) ON DELETE CASCADE,
    alert_type VARCHAR,
    criteria_met JSONB,
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE ai_tasks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    task_type VARCHAR NOT NULL CHECK (task_type IN ('copywriting', 'image_generation', 'video_generation')),
    provider VARCHAR,
    model VARCHAR,
    input_params JSONB NOT NULL,
    output_result JSONB,
    status VARCHAR CHECK (status IN ('pending', 'processing', 'completed', 'failed')) DEFAULT 'pending',
    progress INT DEFAULT 0,
    error_message TEXT,
    cost DECIMAL DEFAULT 0,
    created_by UUID REFERENCES users(id),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE publish_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    content_id UUID REFERENCES contents(id) ON DELETE CASCADE,
    platform VARCHAR NOT NULL,
    account_id UUID REFERENCES platform_accounts(id),
    platform_post_id VARCHAR,
    platform_post_url TEXT,
    status VARCHAR CHECK (status IN ('pending', 'queued', 'publishing', 'published', 'failed', 'under_review')) DEFAULT 'pending',
    scheduled_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    error_message TEXT,
    retry_count INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR NOT NULL,
    title VARCHAR,
    body TEXT,
    data JSONB,
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider VARCHAR NOT NULL,
    key_name VARCHAR,
    encrypted_key TEXT NOT NULL,
    is_active BOOLEAN DEFAULT true,
    daily_limit INT,
    used_today INT DEFAULT 0,
    last_reset_at DATE DEFAULT CURRENT_DATE,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO roles (id, name, description, permissions) VALUES
    (uuid_generate_v4(), 'super_admin', '超级管理员，拥有全部权限', '{"all": true}'::jsonb),
    (uuid_generate_v4(), 'operator', '运营人员，管理内容和发布', '{"content": {"read": true, "write": true, "delete": true}, "publish": {"read": true, "write": true}, "collection": {"read": true, "write": true}, "analytics": {"read": true}}'::jsonb),
    (uuid_generate_v4(), 'editor', '编辑人员，创建和编辑内容', '{"content": {"read": true, "write": true}, "assets": {"read": true, "write": true}, "ai": {"read": true, "write": true}}'::jsonb),
    (uuid_generate_v4(), 'analyst', '分析师，查看数据和洞察', '{"content": {"read": true}, "collection": {"read": true}, "analytics": {"read": true}, "sentiment": {"read": true}}'::jsonb),
    (uuid_generate_v4(), 'viewer', '只读用户，仅查看权限', '{"content": {"read": true}, "analytics": {"read": true}}'::jsonb);
