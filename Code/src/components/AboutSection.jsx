import React, { Suspense, lazy } from 'react';
import { Award, Compass } from 'lucide-react';
import { portfolioData } from '../data/portfolioData';

const AsciiPortrait = lazy(() => import('./AsciiPortrait'));

export default function AboutSection() {
  const { profile } = portfolioData;

  return (
    <section id="about" className="relative py-28 px-4 sm:px-6 lg:px-8 z-10 max-w-7xl mx-auto">
      {/* Section Header */}
      <div className="flex items-center gap-4 mb-4">
        <span className="font-mono text-xs text-amber-700 dark:text-amber-400 tracking-widest uppercase">01 // IDENTITY</span>
        <div className="h-px flex-1 bg-gradient-to-r from-amber-500/40 dark:from-amber-500/30 to-transparent"></div>
      </div>

      {/* Row 1: Editorial Identity Bio + Interactive Living ASCII Portrait */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left Column: Heading and Editorial Narrative */}
        <div className="lg:col-span-7">
          <h2 className="font-display font-black text-3xl sm:text-5xl text-zinc-900 dark:text-white mb-6 uppercase tracking-tight">
            Engineering Systems <br />
            <span className="text-gold-gradient">Of High Intelligence</span>
          </h2>

          <div className="prose dark:prose-invert max-w-none text-zinc-700 dark:text-zinc-300 space-y-5 text-sm sm:text-base leading-relaxed font-light">
            <p>
              {profile.bio}
            </p>
            <p className="border-l-2 border-amber-500/60 pl-4 italic text-zinc-800 dark:text-zinc-300 bg-amber-500/5 py-2 rounded-r">
              "{profile.mission}"
            </p>
            <p>
              {profile.experienceHighlights}
            </p>
          </div>
        </div>

        {/* Right Column: Interactive Living ASCII Portrait */}
        <div className="lg:col-span-5">
          <Suspense
            fallback={
              <div className="h-[420px] sm:h-[460px] rounded-2xl bg-[#030306] border border-amber-500/30 flex items-center justify-center font-mono text-xs text-amber-400/70">
                INITIALIZING_ASCII_MESH...
              </div>
            }
          >
            <AsciiPortrait />
          </Suspense>
        </div>
      </div>

      {/* Row 2: Core Exploration Vectors + Leadership & Recognition */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start mt-12">
        {/* Left Column: Core Interests Grid */}
        <div className="lg:col-span-5">
          <div className="glass-panel p-6 rounded-2xl shadow-lg dark:shadow-black/50">
            <h3 className="font-mono text-xs text-amber-700 dark:text-amber-400/90 tracking-widest uppercase mb-5 flex items-center gap-2 pb-4 border-b border-zinc-200 dark:border-zinc-800/80">
              <Compass className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Core Exploration Vectors</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
              {profile.coreInterests.map((interest, i) => (
                <div
                  key={i}
                  className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-white/80 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800/80 text-xs text-zinc-800 dark:text-zinc-300 hover:border-amber-500/40 hover:text-amber-700 dark:hover:text-amber-200 transition-colors shadow-sm dark:shadow-none"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                  <span>{interest}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Leadership & Honors Card Deck */}
        <div className="lg:col-span-7">
          <div className="glass-panel p-6 rounded-2xl shadow-lg dark:shadow-black/50">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-200 dark:border-zinc-800/80 mb-5">
              <div className="flex items-center gap-2.5">
                <Award className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <span className="font-display font-bold text-sm tracking-wide text-zinc-900 dark:text-zinc-100">
                  Leadership & Recognition
                </span>
              </div>
              <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400 font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30">
                VERIFIED
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {profile.leadership.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-white/70 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800/60 hover:border-amber-500/40 transition-all duration-300 shadow-sm dark:shadow-none"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-xs text-amber-700 dark:text-amber-300">
                      {item.title}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                      {item.organization}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 font-light leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
