package com.base.service;

import com.base.BaseProcessor;
import org.apache.camel.Exchange;
import org.springframework.stereotype.Component;

/** Writes an audit line for each payment (demo file for eComZline; not real code). A Camel Processor through
 *  BaseProcessor, but in a service folder and named like a Handler: found by Processor › Find in other folders. */
@Component("auditTrail")
public class AuditTrailHandler extends BaseProcessor {

    @Override
    protected void handle(Exchange exchange) {
        exchange.setProperty("audited", Boolean.TRUE);
    }
}
