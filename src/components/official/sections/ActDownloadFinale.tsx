import { ArrowUp, Download, ExternalLink } from 'lucide-react';
import {
  CHARACTER_DOSSIER,
  SITE_META,
  SYSTEM_SPECS,
} from '../../../data/officialSiteData';
import {
  APP_VERSION,
  LATEST_PORTABLE_ZIP_URL,
  LATEST_SETUP_DOWNLOAD_URL,
  REPO_RELEASES_URL,
} from '../../../utils/launcherEnv';

interface ActDownloadFinaleProps {
  onScrollTop: () => void;
}

export function ActDownloadFinale({ onScrollTop }: ActDownloadFinaleProps) {
  return (
    <section
      id="act-client-dispatch"
      data-act="act-6-client-dispatch"
      aria-label="终章客户端下载与配置说明"
      className="relative border-t border-[#efe6d2]/12 bg-[#080a09] pt-24 pb-12 sm:pt-32"
    >
      <div className="relative z-30 mx-auto max-w-[1380px] px-6 sm:px-12 lg:px-16">
        {/* Primary Dispatch Altar */}
        <div className="border border-[#efe6d2]/14 bg-[#101412]/94 p-7 sm:p-12">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7">
              <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]">
                终章 · {SITE_META.docNo} · 领单入楼
              </p>
              <h2 className="font-kaiti-cn mt-3 text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[1.1] tracking-[0.12em] text-[#efe6d2]">
                天亮之前，把账查完
              </h2>
              <p className="mt-4 max-w-[38rem] text-[16px] leading-[1.82] text-[#c2b9a5]">
                {SYSTEM_SPECS.archiveNote}
              </p>
            </div>

            <div className="flex flex-col gap-3 lg:col-span-5">
              <a
                href={LATEST_SETUP_DOWNLOAD_URL}
                className="cine-btn inline-flex items-center justify-center gap-2.5 border border-[#dfc284] bg-[#efe6d2] px-6 py-4 text-[16px] font-semibold tracking-[0.14em] text-[#0c0e0d] hover:bg-[#fbf5e7]"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>下载 Windows 安装程序 (.exe)</span>
              </a>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <a
                  href={LATEST_PORTABLE_ZIP_URL}
                  className="cine-btn inline-flex items-center justify-center gap-2 border border-[#dfc284]/45 bg-[#141916] px-4 py-3.5 text-[14px] tracking-[0.1em] text-[#efe6d2] hover:border-[#dfc284]"
                >
                  <Download className="h-3.5 w-3.5 shrink-0 text-[#dfc284]" aria-hidden="true" />
                  <span>绿色免安装版 (.zip)</span>
                </a>
                <a
                  href={REPO_RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="cine-btn inline-flex items-center justify-center gap-2 border border-[#efe6d2]/20 bg-[#0c0f0d] px-4 py-3.5 text-[14px] tracking-[0.1em] text-[#d5ccb8] hover:border-[#efe6d2]/55 hover:text-[#efe6d2]"
                >
                  <span>全部发行版</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* 1999 Technical Ledger & Personnel Dossier */}
        <div className="mt-14 grid gap-12 lg:grid-cols-12">
          {/* Left 7 cols: Hardware specs, SmartScreen notes & Controls */}
          <div className="space-y-10 lg:col-span-7">
            <div>
              <h3 className="font-kaiti-cn border-b border-[#efe6d2]/12 pb-3 text-[21px] tracking-[0.14em] text-[#efe6d2]">
                运行规格与安装说明
              </h3>
              <dl className="divide-y divide-[#efe6d2]/10">
                {SYSTEM_SPECS.requirements.map((req) => (
                  <div
                    key={req.label}
                    className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-12 sm:gap-4"
                  >
                    <dt className="text-[13.5px] tracking-[0.1em] text-[#9d9582] sm:col-span-3">
                      {req.label}
                    </dt>
                    <dd className="text-[14.5px] text-[#efe6d2]/92 sm:col-span-9">
                      <div>{req.value}</div>
                      {req.note && (
                        <div className="mt-0.5 text-[13px] text-[#9d9582]">{req.note}</div>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>

              <ul className="mt-5 space-y-2 border-l-2 border-[#dfc284]/45 pl-4 text-[13.5px] leading-[1.75] text-[#aba28f]">
                {SYSTEM_SPECS.installNotes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="font-kaiti-cn border-b border-[#efe6d2]/12 pb-3 text-[21px] tracking-[0.14em] text-[#efe6d2]">
                夜间巡楼常用键位
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                {SYSTEM_SPECS.controls.map((ctrl) => (
                  <div key={ctrl.keycap} className="flex items-start gap-3">
                    <kbd className="font-mono-meter mt-0.5 inline-flex min-w-[54px] shrink-0 justify-center border border-[#dfc284]/45 bg-[#121714] px-2 py-1 text-[12px] text-[#dfc284]">
                      {ctrl.keycap}
                    </kbd>
                    <div>
                      <div className="text-[14.5px] text-[#efe6d2]">{ctrl.label}</div>
                      <p className="mt-0.5 text-[13px] leading-[1.6] text-[#9d9582]">
                        {ctrl.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right 5 cols: Personnel archive */}
          <div className="lg:col-span-5">
            <h3 className="font-kaiti-cn border-b border-[#efe6d2]/12 pb-3 text-[21px] tracking-[0.14em] text-[#efe6d2]">
              卷宗涉事名录
            </h3>
            <div className="divide-y divide-[#efe6d2]/10">
              {CHARACTER_DOSSIER.map((person) => (
                <article key={person.id} className="py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-kaiti-cn text-[18px] tracking-[0.12em] text-[#efe6d2]">
                        {person.name}
                      </span>
                      <span className="text-[13px] text-[#9d9582]">{person.role}</span>
                    </div>
                    <span className="font-mono-meter border border-[#efe6d2]/15 px-2 py-0.5 text-[11px] tracking-[0.1em] text-[#dfc284]/90">
                      {person.badge}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13.5px] leading-[1.72] text-[#b4ab97]">
                    {person.record}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </div>

        {/* Quiet archival footer */}
        <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-[#efe6d2]/12 pt-7 text-[12.5px] tracking-[0.14em] text-[#9d9582]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-mono-meter text-[#efe6d2]/85">
              {SITE_META.docNo} · v{APP_VERSION}
            </span>
            <span>{SYSTEM_SPECS.engineLabel}</span>
            <span>{SITE_META.issuer}</span>
          </div>

          <button
            type="button"
            onClick={onScrollTop}
            className="cine-btn inline-flex cursor-pointer items-center gap-2 border border-[#efe6d2]/18 px-3.5 py-2 text-[12px] tracking-[0.16em] text-[#efe6d2]/85 hover:border-[#dfc284]/65 hover:text-[#dfc284]"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>回到楼门</span>
          </button>
        </footer>
      </div>
    </section>
  );
}
