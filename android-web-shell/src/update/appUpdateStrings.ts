import type { UpdateLocale } from './appUpdateNotice';

export interface AppUpdateStrings {
  title: (version: string) => string;
  current: (version: string) => string;
  showAll: string;
  showLess: string;
  later: string;
  update: string;
  openedTitle: string;
  openedHint: string;
  downloadAgain: string;
  close: string;
  latest: (version: string) => string;
  error: string;
}

export const APP_UPDATE_STRINGS: Record<UpdateLocale, AppUpdateStrings> = {
  vi: {
    title: (version) => `Đã có phiên bản ${version}`,
    current: (version) => `Bạn đang dùng ${version}`,
    showAll: 'Xem tất cả',
    showLess: 'Thu gọn',
    later: 'Để sau',
    update: 'Cập nhật',
    openedTitle: 'Đang tải trong trình duyệt',
    openedHint: 'Tải xong, mở file vừa tải rồi chọn Cập nhật. Dữ liệu và đăng nhập được giữ nguyên.',
    downloadAgain: 'Tải lại',
    close: 'Đóng',
    latest: (version) => `Bạn đang dùng phiên bản mới nhất (${version})`,
    error: 'Chưa kiểm tra được phiên bản mới. Hãy thử lại khi có mạng.',
  },
  en: {
    title: (version) => `Version ${version} is available`,
    current: (version) => `You have ${version}`,
    showAll: 'Show all',
    showLess: 'Show less',
    later: 'Later',
    update: 'Update',
    openedTitle: 'Downloading in your browser',
    openedHint: 'When it finishes, open the file and choose Update. Your data and sign-in stay.',
    downloadAgain: 'Download again',
    close: 'Close',
    latest: (version) => `You have the latest version (${version})`,
    error: 'Could not check for updates. Try again when you are online.',
  },
  ja: {
    title: (version) => `バージョン ${version} が公開されました`,
    current: (version) => `現在のバージョン: ${version}`,
    showAll: 'すべて表示',
    showLess: '折りたたむ',
    later: 'あとで',
    update: '更新する',
    openedTitle: 'ブラウザでダウンロード中',
    openedHint: '完了したらファイルを開き「更新」を選んでください。データとログインは保持されます。',
    downloadAgain: '再ダウンロード',
    close: '閉じる',
    latest: (version) => `最新バージョンです (${version})`,
    error: '更新を確認できませんでした。オンラインのときにもう一度お試しください。',
  },
};
