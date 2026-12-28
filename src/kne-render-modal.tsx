import type { ComponentProps, ReactElement } from 'react';
import { Modal } from 'antd';

type ModalLikeProps = ComponentProps<typeof Modal> & {
  formProps?: unknown;
  saveText?: unknown;
  autoClose?: unknown;
};

/**
 * @kne/form-info 的 FormModal 用 Object.assign 合并默认 renderModal 与调用参数。
 * @kne/live-package 打开「包信息」/「样式导入」弹窗时显式传入 renderModal: undefined，
 * 会覆盖默认实现，导致 `renderModal is not a function`。
 * 通过 LiveComponentEditor 官方 renderModal 入口提供等价实现，剥离表单专用字段后交给 antd Modal。
 */
export function renderKneModal(props: ModalLikeProps): ReactElement {
  const { styles, ...rest } = props;
  const modalProps: Record<string, unknown> = {
    // antd Modal 默认 top: 100px 偏上，统一改为窗口正中；内容过高时 body 内部滚动，避免超出窗口被裁
    centered: true,
    ...rest,
    styles: {
      body: { maxHeight: 'calc(100vh - 140px)', overflowY: 'auto' },
      ...styles,
    },
  };
  delete modalProps.formProps;
  delete modalProps.saveText;
  delete modalProps.autoClose;
  return <Modal {...(modalProps as ComponentProps<typeof Modal>)} />;
}
