package com.base.processor.fraud;

import org.apache.camel.Exchange;
import org.apache.camel.Processor;
import org.springframework.stereotype.Component;

/** Scores a payment for fraud (demo file for eComZline; not real code). A named component. */
@Component("fraudScore")
public class FraudScoreProcessor implements Processor {

    @Override
    public void process(Exchange exchange) throws Exception {
        exchange.setProperty("fraudScore", FraudRules.score(exchange.getIn().getBody(String.class)));
    }
}
