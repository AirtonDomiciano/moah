import { ROOT_CONTEXT, SpanStatusCode, trace, TraceFlags } from "@opentelemetry/api";
import { SeverityNumber } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter, AggregationTemporalityPreference } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import {
  AggregationType,
  createAllowListAttributesProcessor,
  InstrumentType,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { BasicTracerProvider, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import type { TelemetryEvent } from "../../domain/observability.js";
import type { ObservabilityConfig } from "./config.js";
import { logAttributes, logBody } from "./logger/index.js";
import { metricPoints } from "./metrics/index.js";
import { spanAttributes, spanTimes } from "./tracing/index.js";

const LABEL_ALLOW = [
  "provider", "model", "status", "category", "synthetic", "domain", "decision",
  "tool", "agent", "stage", "result", "direction",
];

export interface TelemetryRuntime {
  push(event: TelemetryEvent): void;
  flush(): Promise<void>;
}

/** Exporta em lote no encerramento. O processo curto não depende de scrape em /metrics. */
export function createTelemetryRuntime(config: ObservabilityConfig): TelemetryRuntime {
  const endpoint = config.endpoint ?? "http://127.0.0.1:4318";
  const resource = resourceFromAttributes({ "service.name": config.serviceName });
  const timeout = config.flushMs;
  const exporterOptions = { timeoutMillis: timeout };
  const traceExporter = new OTLPTraceExporter({ ...exporterOptions, url: `${endpoint}/v1/traces` });
  const metricExporter = new OTLPMetricExporter({
    ...exporterOptions,
    url: `${endpoint}/v1/metrics`,
    temporalityPreference: AggregationTemporalityPreference.DELTA,
  });
  const logExporter = new OTLPLogExporter({ ...exporterOptions, url: `${endpoint}/v1/logs` });
  const tracerProvider = new BasicTracerProvider({
    resource,
    spanProcessors: [new SimpleSpanProcessor(traceExporter)],
  });
  const reader = new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 3_600_000,
    exportTimeoutMillis: timeout,
  });
  const meterProvider = new MeterProvider({
    resource,
    readers: [reader],
    views: [
      {
        instrumentType: InstrumentType.HISTOGRAM,
        instrumentName: "moah_*",
        aggregation: { type: AggregationType.EXPONENTIAL_HISTOGRAM, options: { maxSize: 160 } },
        aggregationCardinalityLimit: 200,
        attributesProcessors: [createAllowListAttributesProcessor(LABEL_ALLOW)],
      },
      {
        instrumentType: InstrumentType.COUNTER,
        instrumentName: "moah_*",
        aggregationCardinalityLimit: 200,
        attributesProcessors: [createAllowListAttributesProcessor(LABEL_ALLOW)],
      },
    ],
  });
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
  });
  const tracer = tracerProvider.getTracer("moah", "0.1.0");
  const meter = meterProvider.getMeter("moah", "0.1.0");
  const logger = loggerProvider.getLogger("moah", "0.1.0");
  const counters = new Map<string, ReturnType<typeof meter.createCounter>>();
  const histograms = new Map<string, ReturnType<typeof meter.createHistogram>>();
  const pending: TelemetryEvent[] = [];
  let closed = false;

  return {
    push(event) {
      if (closed || pending.length >= 500) return;
      pending.push(event);
    },
    async flush() {
      if (closed) return;
      closed = true;
      const batch = pending.splice(0);
      try {
        for (const event of batch) deliver(event);
      } catch {
        // A exportação não pode impedir o encerramento.
      }
      await Promise.race([
        Promise.allSettled([
          tracerProvider.forceFlush({ timeoutMillis: timeout }),
          meterProvider.forceFlush({ timeoutMillis: timeout }),
          loggerProvider.forceFlush({ timeoutMillis: timeout }),
        ]),
        sleep(timeout),
      ]);
      await Promise.race([
        Promise.allSettled([tracerProvider.shutdown(), meterProvider.shutdown(), loggerProvider.shutdown()]),
        sleep(timeout),
      ]);
    },
  };

  function deliver(event: TelemetryEvent): void {
    for (const point of metricPoints(event)) {
      if (point.kind === "counter") {
        let counter = counters.get(point.name);
        if (!counter) {
          counter = meter.createCounter(point.name, { description: point.name, unit: "1" });
          counters.set(point.name, counter);
        }
        counter.add(point.value, point.labels);
      } else {
        let histogram = histograms.get(point.name);
        if (!histogram) {
          histogram = meter.createHistogram(point.name, {
            description: point.name,
            unit: point.name.endsWith("_seconds") || point.name.endsWith("_per_second") ? "s" : "1",
          });
          histograms.set(point.name, histogram);
        }
        histogram.record(point.value, point.labels);
      }
    }
    const times = spanTimes(event);
    const parent = event.parentSpanId
      ? trace.setSpanContext(ROOT_CONTEXT, {
          traceId: event.traceId,
          spanId: event.parentSpanId,
          traceFlags: TraceFlags.SAMPLED,
          isRemote: true,
        })
      : ROOT_CONTEXT;
    const span = tracer.startSpan(event.event, { startTime: times.start, attributes: spanAttributes(event) }, parent);
    span.setStatus({ code: event.status === "error" ? SpanStatusCode.ERROR : SpanStatusCode.OK });
    logger.emit({
      severityNumber: severity(event.level),
      severityText: event.level.toUpperCase(),
      body: logBody(event),
      attributes: logAttributes(event),
      timestamp: times.end,
      context: trace.setSpan(ROOT_CONTEXT, span),
    });
    span.end(times.end);
  }
}

function severity(level: TelemetryEvent["level"]): SeverityNumber {
  if (level === "debug") return SeverityNumber.DEBUG;
  if (level === "warn") return SeverityNumber.WARN;
  if (level === "error") return SeverityNumber.ERROR;
  return SeverityNumber.INFO;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
