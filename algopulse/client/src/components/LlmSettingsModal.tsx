import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { testLlmConnection } from '../services/api';
import type { LlmConfig } from '../types';

const PRESETS: Record<string, { baseUrl: string; model: string }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  dashscope: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
};

interface Props {
  open: boolean;
  tutorial?: boolean;
  onClose: () => void;
  config: LlmConfig;
  onSave: (config: LlmConfig) => void;
}

export function LlmSettingsModal({ open, ...props }: Props) {
  return open ? <SettingsDialog {...props} /> : null;
}

function SettingsDialog({ onClose, config, onSave, tutorial }: Omit<Props, 'open'>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(config);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ success: boolean; text: string } | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);

  async function test() {
    setTesting(true);
    setStatus(null);
    try {
      const result = await testLlmConnection(draft);
      setStatus({ success: result.ok, text: result.ok ? '连接成功' : result.error ?? '无法连接' });
    } catch (cause) {
      setStatus({ success: false, text: (cause as Error).message });
    } finally {
      setTesting(false);
    }
  }

  return (
    <dialog ref={dialog} className="glass modal" data-tutorial-api={tutorial} onCancel={onClose} aria-labelledby="model-title">
      <form onSubmit={(event) => { event.preventDefault(); onSave(draft); onClose(); }}>
        <div className="modal-header">
          <h2 id="model-title">伴学设置</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="关闭伴学设置"><X size={20} /></button>
        </div>
        <p className="field-help">本地提示根据运行证据生成。启用在线模型后，请求提示会发送当前代码、执行快照和对话。</p>
        {tutorial && <p className="tutorial-api-note" role="note">选择服务商后填入自己的密钥，再测试连接并保存。已有可用配置时可直接关闭。</p>}
        <label>服务商<select value={draft.provider} onChange={(event) => {
          const provider = event.target.value;
          setDraft({ ...draft, provider, ...PRESETS[provider] });
          setStatus(null);
        }}>
          <option value="deepseek">DeepSeek</option>
          <option value="dashscope">通义千问</option>
          <option value="openai">OpenAI</option>
        </select></label>
        <label>接口地址<input value={draft.baseUrl} type="url" onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })} /></label>
        <label>模型名称<input value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.target.value })} /></label>
        <label data-tutorial-api-key={tutorial}>API Key<input type="password" value={draft.apiKey} autoComplete="off"
          onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })} /></label>
        <p className="field-help">在这里填写的密钥保存在当前浏览器。</p>
        {status && <p role="status" className={status.success ? 'field-help positive' : 'field-help error-text'}>{status.text}</p>}
        <div className="modal-footer">
          <button type="button" className="quiet-button" onClick={test} disabled={testing || !draft.apiKey.trim()}>{testing ? '测试中…' : '测试连接'}</button>
          <button type="submit" className="primary-button">保存</button>
        </div>
      </form>
    </dialog>
  );
}
